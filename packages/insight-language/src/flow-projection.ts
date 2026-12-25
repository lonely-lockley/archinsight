import type {
  FlowDeploymentParticipation,
  FlowEdgeParticipation,
  FlowRenderParticipation,
  LinkedEdge,
  LinkedElement,
  LinkedFlowInteraction,
  LinkProjectResult,
  RenderGraph,
  RenderGraphEdge,
} from "./contracts.js";
import { linkedOpaqueId } from "./linked-edge-id.js";
import { flowIndex, type FlowStep } from "./flow-deployment-index.js";
import { parseDiagramOccurrenceId } from "./occurrence-identity.js";
import { orderFlowPlayback } from "./flow-render-identity.js";

export interface FlowProjectionOptions {
  readonly includeObservedOnly?: boolean;
  readonly projectEndpoint?: (elementId: string) => readonly FlowProjectedEndpoint[];
  readonly detail?: "routes" | "interactions";
}

export interface FlowProjectedEndpoint {
  readonly id: string;
  readonly external?: boolean;
}

export function renderedEdgeFlowParticipations(
  result: LinkProjectResult,
  edge: RenderGraphEdge,
): readonly FlowRenderParticipation[] {
  if (edge.flowParticipations !== undefined) return edge.flowParticipations;
  if (edge.flowRoutes === undefined) return [];
  const index = flowIndex(result);
  return edge.flowRoutes.flatMap((route) => index.routeSteps(route.routeId).map(({ flow, interaction }) =>
    renderParticipation(flow.sourceIdentity, interaction, {
      flowId: flow.id, interactionId: interaction.id, ordinal: interaction.ordinal, ...route,
    })));
}

export function projectFlowsOntoRenderGraph(
  result: LinkProjectResult,
  graph: RenderGraph,
  options: FlowProjectionOptions = {},
): RenderGraph {
  if (!result.flows?.length) return graph;
  const index = flowIndex(result);
  const compact = options.detail === "routes";
  const steps = compact ? index.routeRepresentatives() : result.flows.flatMap((flow) =>
    flow.interactions.map((interaction) => ({ flow, interaction })));
  const elementsById = new Map(result.elements.map((element) => [element.id, element]));
  const logicalEdgesById = new Map(result.edges.map((edge) => [edge.id, edge]));
  const visibleByCanonicalId = visibleOccurrencesByCanonicalId(graph);
  const edges = [...graph.edges];
  const elements = { ...graph.elements };
  const externalElements = new Set(graph.externalElements);
  const edgesByLogicalId = new Map<string, number[]>();
  const selections = new Map<number, Map<string, { readonly step: FlowStep; readonly data: FlowRenderParticipation }>>();
  const attach = (edgeIndex: number, step: FlowStep, item: FlowEdgeParticipation & Partial<FlowDeploymentParticipation>): void => {
    let selected = selections.get(edgeIndex);
    if (selected === undefined) {
      selected = new Map();
      selections.set(edgeIndex, selected);
    }
    const key = JSON.stringify([step.interaction.id, item.environment, item.physicalOrder]);
    if (!selected.has(key)) {
      selected.set(key, { step, data: renderParticipation(step.flow.sourceIdentity, step.interaction, item) });
    }
  };
  for (const [edgeIndex, edge] of edges.entries()) {
    const values = edgesByLogicalId.get(edge.edge.id) ?? [];
    values.push(edgeIndex);
    edgesByLogicalId.set(edge.edge.id, values);
  }
  const visibleSynthetic = [...index.syntheticEdges.values()].flatMap((edge) => {
    const sources = visibleOccurrences(edge.source, elementsById, visibleByCanonicalId);
    const targets = visibleOccurrences(edge.target, elementsById, visibleByCanonicalId);
    return sources.length === 0 || targets.length === 0 ? [] : [{ edge, sources, targets }];
  });
  const visibleEdgeIds = new Set([...edgesByLogicalId.keys(), ...visibleSynthetic.map(({ edge }) => edge.id)]);
  const byPhysicalEdge = new Map<string, Array<{ step: FlowStep; item: FlowDeploymentParticipation }>>();
  for (const step of steps) {
    if (!index.usesVisibleDeploymentEdge(step, visibleEdgeIds)) continue;
    for (const item of index.deploymentParticipations(step)) {
      if (!visibleEdgeIds.has(item.deploymentEdgeId)) continue;
      const values = byPhysicalEdge.get(item.deploymentEdgeId) ?? [];
      values.push({ step, item });
      byPhysicalEdge.set(item.deploymentEdgeId, values);
    }
  }
  const observedByKey = new Map<string, number>();
  for (const [edgeIndex, edge] of edges.entries()) {
    for (const { step, item } of byPhysicalEdge.get(edge.edge.id) ?? []) attach(edgeIndex, step, item);
  }
  for (const { edge, sources, targets } of visibleSynthetic) {
    for (const { step, item } of byPhysicalEdge.get(edge.id) ?? []) {
      for (const source of sources) {
        for (const target of targets) {
          if (source === target
              || !occurrenceMatchesEnvironment(source, item.environment, graph.context, elementsById)
              || !occurrenceMatchesEnvironment(target, item.environment, graph.context, elementsById)) continue;
          const key = ["deployment-use", edge.id, source, target].join("\0");
          const existing = observedByKey.get(key);
          const edgeIndex = existing ?? edges.length;
          if (existing === undefined) {
            observedByKey.set(key, edgeIndex);
            edges.push({ edge, source, target, derived: true, projected: true });
          }
          attach(edgeIndex, step, item);
        }
      }
    }
  }
  const renderedEdgesByRelationship = indexRenderedEdgesByRelationship(edges);

  for (const step of steps) {
    const { flow, interaction } = step;
    if (interaction.conformance === "local"
        || interaction.conformance === "deployment"
        || interaction.conformance === "unresolved") continue;
    const participation = {
      flowId: flow.id,
      interactionId: interaction.id,
      ordinal: interaction.ordinal,
      traversalDirection: interaction.traversalDirection,
    };
    const matchedIndexes = interaction.matchedEdgeIds.flatMap((id) => edgesByLogicalId.get(id) ?? []);
    if (matchedIndexes.length > 0) {
      for (const edgeIndex of compatibleRenderedEdgeIndexes(edges, matchedIndexes, renderedEdgesByRelationship)) {
        attach(edgeIndex, step, participation);
      }
      continue;
    }
    if (options.includeObservedOnly !== true) continue;
    const sources = projectedEndpoints(interaction.logicalSource, elementsById, visibleByCanonicalId, options);
    const targets = projectedEndpoints(interaction.logicalTarget, elementsById, visibleByCanonicalId, options);
    for (const source of sources) {
      for (const target of targets) {
        if (source.id === target.id) continue;
        materializeEndpoint(source, elements, externalElements, elementsById);
        materializeEndpoint(target, elements, externalElements, elementsById);
        const carrier = interaction.conformance === "matched"
          ? logicalEdgesById.get(interaction.matchedEdgeIds[0]!)
          : undefined;
        const observedOnly = interaction.conformance === "missing";
        const key = [source.id, target.id, carrier?.id ?? interaction.type, interaction.operator, observedOnly].join("\0");
        const existing = observedByKey.get(key);
        const edgeIndex = existing ?? edges.length;
        if (existing === undefined) {
          observedByKey.set(key, edgeIndex);
          edges.push({
            edge: carrier ?? observedLinkedEdge(interaction, flow.sourceIdentity, source.id, target.id),
            source: source.id,
            target: target.id,
            derived: true,
            projected: source.id !== interaction.logicalSource || target.id !== interaction.logicalTarget,
            ...(observedOnly ? { observedOnly: true } : {}),
          });
        }
        attach(edgeIndex, step, participation);
      }
    }
  }

  const projected = edges.map((edge, edgeIndex): RenderGraphEdge => {
    const selected = selections.get(edgeIndex);
    if (selected === undefined) return edge;
    if (compact) return {
      ...edge,
      flowRoutes: [...selected.values()].map(({ step, data }) => ({
        routeId: index.routeId(step),
        traversalDirection: data.traversalDirection,
        ...(data.environment === undefined ? {} : { environment: data.environment }),
        ...(data.physicalOrder === undefined ? {} : { physicalOrder: data.physicalOrder }),
        ...(data.physicalContinuousFromPrevious === undefined ? {} : { physicalContinuousFromPrevious: data.physicalContinuousFromPrevious }),
      })),
    };
    return { ...edge, flowParticipations: [...selected.values()].map(({ data }) => data) };
  });
  return { ...graph, elements, externalElements: [...externalElements], edges: compact ? projected : withFlowPlaybackSequence(projected) };
}

function compatibleRenderedEdgeIndexes(
  edges: readonly RenderGraphEdge[],
  matchedIndexes: readonly number[],
  renderedEdgesByRelationship: ReadonlyMap<string, readonly number[]>,
): readonly number[] {
  return [...new Set(matchedIndexes.flatMap((index) => {
    const edge = edges[index];
    return edge === undefined ? [] : renderedEdgesByRelationship.get(renderedRelationshipKey(edge)) ?? [];
  }))];
}

function indexRenderedEdgesByRelationship(
  edges: readonly RenderGraphEdge[],
): ReadonlyMap<string, readonly number[]> {
  const result = new Map<string, number[]>();
  edges.forEach((edge, index) => {
    if (edge.observedOnly === true) return;
    const key = renderedRelationshipKey(edge);
    const values = result.get(key) ?? [];
    values.push(index);
    result.set(key, values);
  });
  return result;
}

function renderedRelationshipKey(edge: RenderGraphEdge): string {
  return [edge.source, edge.target, edge.edge.operator].join("\0");
}

function occurrenceMatchesEnvironment(
  occurrenceId: string,
  environment: string | undefined,
  graphContext: string,
  elementsById: ReadonlyMap<string, LinkedElement>,
): boolean {
  if (environment === undefined) return true;
  const occurrence = parseDiagramOccurrenceId(occurrenceId);
  const qualifier = occurrence.qualifier === undefined ? undefined : elementsById.get(occurrence.qualifier);
  const canonical = elementsById.get(occurrence.canonicalId);
  const candidate = qualifier?.infrastructureEnvironment
    ?? qualifier?.context
    ?? canonical?.infrastructureEnvironment
    ?? canonical?.context;
  return candidate === undefined || candidate === graphContext || candidate === environment;
}

function renderParticipation(
  sourceIdentity: string,
  interaction: LinkedFlowInteraction,
  participation: Pick<FlowEdgeParticipation, "flowId" | "interactionId" | "ordinal" | "traversalDirection">
    & Partial<Pick<FlowDeploymentParticipation,
      "environment" | "physicalOrder" | "physicalTraversalDirection" | "physicalContinuousFromPrevious">>,
): FlowRenderParticipation {
  return {
    flowId: participation.flowId,
    interactionId: participation.interactionId,
    ordinal: participation.ordinal,
    traversalDirection: participation.physicalTraversalDirection ?? participation.traversalDirection,
    sourceIdentity,
    conformance: interaction.conformance,
    ...(participation.environment === undefined ? {} : { environment: participation.environment }),
    ...(participation.physicalOrder === undefined ? {} : { physicalOrder: participation.physicalOrder }),
    ...(participation.physicalContinuousFromPrevious === undefined
      ? {}
      : { physicalContinuousFromPrevious: participation.physicalContinuousFromPrevious }),
  };
}

function visibleOccurrencesByCanonicalId(graph: RenderGraph): ReadonlyMap<string, readonly string[]> {
  const result = new Map<string, string[]>();
  for (const id of Object.keys(graph.elements)) {
    const canonical = parseDiagramOccurrenceId(id).canonicalId;
    const values = result.get(canonical) ?? [];
    values.push(id);
    result.set(canonical, values);
  }
  return result;
}

function visibleOccurrences(
  endpoint: string,
  elementsById: ReadonlyMap<string, LinkedElement>,
  visibleByCanonicalId: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  let current: string | undefined = endpoint;
  const visited = new Set<string>();
  while (current !== undefined && !visited.has(current)) {
    visited.add(current);
    const visible = visibleByCanonicalId.get(current);
    if (visible !== undefined && visible.length > 0) return visible;
    current = elementsById.get(current)?.parent;
  }
  return [];
}

function projectedEndpoints(
  endpoint: string,
  elementsById: ReadonlyMap<string, LinkedElement>,
  visibleByCanonicalId: ReadonlyMap<string, readonly string[]>,
  options: FlowProjectionOptions,
): readonly FlowProjectedEndpoint[] {
  const visible = visibleOccurrences(endpoint, elementsById, visibleByCanonicalId);
  return visible.length > 0
    ? visible.map((id) => ({ id }))
    : options.projectEndpoint?.(endpoint) ?? [];
}

function materializeEndpoint(
  endpoint: FlowProjectedEndpoint,
  elements: Record<string, LinkedElement>,
  externalElements: Set<string>,
  elementsById: ReadonlyMap<string, LinkedElement>,
): void {
  const canonical = parseDiagramOccurrenceId(endpoint.id).canonicalId;
  const element = elementsById.get(canonical);
  if (element !== undefined && elements[endpoint.id] === undefined) {
    elements[endpoint.id] = endpoint.id === canonical ? element : { ...element, id: endpoint.id };
  }
  if (endpoint.external === true) externalElements.add(endpoint.id);
}

function observedLinkedEdge(
  interaction: LinkedFlowInteraction,
  sourceIdentity: string,
  renderedSource: string,
  renderedTarget: string,
): LinkedEdge {
  return {
    id: linkedOpaqueId("flow-observed-edge", [renderedSource, renderedTarget, interaction.type, interaction.operator]),
    source: interaction.logicalSource,
    target: interaction.logicalTarget,
    originSource: interaction.logicalSource,
    originTarget: interaction.logicalTarget,
    operator: interaction.operator,
    type: interaction.type,
    sourceIdentity,
    ...(interaction.declaration === undefined ? {} : { declaration: interaction.declaration }),
    attributes: interaction.attributes,
  };
}

function withFlowPlaybackSequence(edges: readonly RenderGraphEdge[]): readonly RenderGraphEdge[] {
  const values = edges.map((edge) => edge.flowParticipations?.slice());
  type Occurrence = FlowRenderParticipation & {
    edgeIndex: number;
    participationIndex: number;
    source: string;
    target: string;
  };
  const occurrencesByFlow = new Map<string, Occurrence[]>();
  edges.forEach(({ source, target }, edgeIndex) => values[edgeIndex]?.forEach((participation, participationIndex) => {
    const occurrences = occurrencesByFlow.get(participation.flowId) ?? [];
    occurrences.push({ ...participation, edgeIndex, participationIndex, source, target });
    occurrencesByFlow.set(participation.flowId, occurrences);
  }));
  for (const occurrences of occurrencesByFlow.values()) {
    for (const ordered of orderFlowPlayback(occurrences)) {
      const { edgeIndex, participationIndex, source, target, ...participation } = ordered;
      values[edgeIndex]![participationIndex] = participation;
    }
  }
  return edges.map((edge, index) => {
    const items = values[index];
    return items === undefined ? edge : { ...edge, flowParticipations: items.sort(compareParticipation) };
  });
}

function compareParticipation(left: FlowRenderParticipation, right: FlowRenderParticipation): number {
  return left.flowId.localeCompare(right.flowId)
    || (left.playbackOrder ?? left.ordinal) - (right.playbackOrder ?? right.ordinal)
    || left.interactionId.localeCompare(right.interactionId);
}
