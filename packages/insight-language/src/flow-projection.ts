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
import { parseDiagramOccurrenceId } from "./occurrence-identity.js";

export interface FlowProjectionOptions {
  readonly includeObservedOnly?: boolean;
  readonly projectEndpoint?: (elementId: string) => readonly FlowProjectedEndpoint[];
}

export interface FlowProjectedEndpoint {
  readonly id: string;
  readonly external?: boolean;
}

export function projectFlowsOntoRenderGraph(
  result: LinkProjectResult,
  graph: RenderGraph,
  options: FlowProjectionOptions = {},
): RenderGraph {
  const flows = result.flows ?? [];
  if (flows.length === 0) {
    return graph;
  }
  const elementsById = new Map(result.elements.map((element) => [element.id, element]));
  const logicalEdgesById = new Map(result.edges.map((edge) => [edge.id, edge]));
  const flowsById = new Map(flows.map((flow) => [flow.id, flow]));
  const interactionsById = new Map(flows.flatMap((flow) => flow.interactions.map((interaction) => [interaction.id, interaction] as const)));
  const visibleByCanonicalId = visibleOccurrencesByCanonicalId(graph);
  const edges = graph.edges.map((edge) => ({ ...edge }));
  const elements = { ...graph.elements };
  const externalElements = new Set(graph.externalElements);
  const edgesByLogicalId = new Map<string, number[]>();
  for (const [index, edge] of edges.entries()) {
    const values = edgesByLogicalId.get(edge.edge.id) ?? [];
    values.push(index);
    edgesByLogicalId.set(edge.edge.id, values);
  }
  const observedByKey = new Map<string, number>();

  for (const edge of Object.values(result.flowDeploymentEdges ?? {})) {
    const sources = visibleOccurrences(edge.source, elementsById, visibleByCanonicalId);
    const targets = visibleOccurrences(edge.target, elementsById, visibleByCanonicalId);
    for (const item of result.flowParticipationsByDeploymentEdge?.[edge.id] ?? []) {
      const flow = flowsById.get(item.flowId);
      const interaction = interactionsById.get(item.interactionId);
      if (flow === undefined || interaction === undefined) continue;
      const participation = renderParticipation(flow.sourceIdentity, interaction, item);
      for (const source of sources) {
        for (const target of targets) {
          if (source === target
              || !occurrenceMatchesEnvironment(source, item.environment, graph.context, elementsById)
              || !occurrenceMatchesEnvironment(target, item.environment, graph.context, elementsById)) continue;
          const key = ["deployment-use", edge.id, source, target].join("\0");
          const existing = observedByKey.get(key);
          if (existing !== undefined) {
            edges[existing] = withFlowParticipation(edges[existing]!, participation);
            continue;
          }
          const next: RenderGraphEdge = {
            edge,
            source,
            target,
            derived: true,
            projected: true,
            flowParticipations: [participation],
          };
          observedByKey.set(key, edges.length);
          edges.push(next);
        }
      }
    }
  }
  for (const [index, edge] of edges.entries()) {
    for (const item of result.flowParticipationsByDeploymentEdge?.[edge.edge.id] ?? []) {
      const flow = flowsById.get(item.flowId);
      const interaction = interactionsById.get(item.interactionId);
      if (flow === undefined || interaction === undefined) continue;
      edges[index] = withFlowParticipation(edges[index]!, renderParticipation(flow.sourceIdentity, interaction, item));
    }
  }
  const renderedEdgesByRelationship = indexRenderedEdgesByRelationship(edges);

  for (const flow of flows) {
    for (const interaction of flow.interactions) {
      if (interaction.conformance === "local"
        || interaction.conformance === "deployment"
        || interaction.conformance === "unresolved") continue;
      const participation = renderParticipation(flow.sourceIdentity, interaction, {
        flowId: flow.id,
        interactionId: interaction.id,
        ordinal: interaction.ordinal,
        traversalDirection: interaction.traversalDirection,
      });
      const matchedIndexes = interaction.matchedEdgeIds.flatMap((id) => edgesByLogicalId.get(id) ?? []);
      if (matchedIndexes.length > 0) {
        for (const index of compatibleRenderedEdgeIndexes(edges, matchedIndexes, renderedEdgesByRelationship)) {
          edges[index] = withFlowParticipation(edges[index]!, participation);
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
          if (existing !== undefined) {
            edges[existing] = withFlowParticipation(edges[existing]!, participation);
            continue;
          }
          const next: RenderGraphEdge = {
            edge: carrier ?? observedLinkedEdge(interaction, flow.sourceIdentity, source.id, target.id),
            source: source.id,
            target: target.id,
            derived: true,
            projected: source.id !== interaction.logicalSource || target.id !== interaction.logicalTarget,
            ...(observedOnly ? { observedOnly: true } : {}),
            flowParticipations: [participation],
          };
          observedByKey.set(key, edges.length);
          edges.push(next);
        }
      }
    }
  }

  const sequencedEdges = withFlowPlaybackSequence(edges);
  return { ...graph, elements, externalElements: [...externalElements], edges: sequencedEdges.map((edge) => edge.flowParticipations === undefined
    ? edge
    : { ...edge, flowParticipations: [...edge.flowParticipations].sort(compareParticipation) }) };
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

function withFlowParticipation(edge: RenderGraphEdge, participation: FlowRenderParticipation): RenderGraphEdge {
  if (edge.flowParticipations?.some((item) => item.interactionId === participation.interactionId
      && item.environment === participation.environment
      && item.physicalOrder === participation.physicalOrder) === true) {
    return edge;
  }
  return { ...edge, flowParticipations: [...(edge.flowParticipations ?? []), participation] };
}

function withFlowPlaybackSequence(edges: readonly RenderGraphEdge[]): readonly RenderGraphEdge[] {
  const result = edges.map((edge) => edge.flowParticipations === undefined
    ? edge
    : { ...edge, flowParticipations: edge.flowParticipations.map((participation) => ({ ...participation })) });
  const occurrencesByFlow = new Map<string, Array<{
    readonly edgeIndex: number;
    readonly participationIndex: number;
    readonly edge: RenderGraphEdge;
    readonly participation: FlowRenderParticipation;
  }>>();
  result.forEach((edge, edgeIndex) => edge.flowParticipations?.forEach((participation, participationIndex) => {
    const occurrences = occurrencesByFlow.get(participation.flowId) ?? [];
    occurrences.push({ edgeIndex, participationIndex, edge, participation });
    occurrencesByFlow.set(participation.flowId, occurrences);
  }));
  for (const occurrences of occurrencesByFlow.values()) {
    occurrences.sort((left, right) => left.participation.ordinal - right.participation.ordinal
      || (left.participation.physicalOrder ?? Number.MAX_SAFE_INTEGER)
        - (right.participation.physicalOrder ?? Number.MAX_SAFE_INTEGER)
      || (left.participation.environment ?? "").localeCompare(right.participation.environment ?? "")
      || left.edgeIndex - right.edgeIndex
      || left.participationIndex - right.participationIndex);
    const previousByEnvironment = new Map<string, typeof occurrences[number]>();
    let playbackOrder = 0;
    let previousPhase: string | undefined;
    occurrences.forEach((occurrence) => {
      const phase = `${occurrence.participation.ordinal}\0${occurrence.participation.physicalOrder ?? "logical"}`;
      if (phase !== previousPhase) {
        playbackOrder += 1;
        previousPhase = phase;
      }
      const environment = occurrence.participation.environment ?? "";
      const previous = previousByEnvironment.get(environment);
      const playbackContinuousFromPrevious = previous !== undefined
        && renderOccurrencesConnect(previous, occurrence);
      const edge = result[occurrence.edgeIndex]!;
      const participations = [...edge.flowParticipations!];
      participations[occurrence.participationIndex] = {
        ...occurrence.participation,
        playbackOrder,
        playbackContinuousFromPrevious,
      };
      result[occurrence.edgeIndex] = { ...edge, flowParticipations: participations };
      previousByEnvironment.set(environment, occurrence);
    });
  }
  return result;
}

function renderOccurrencesConnect(
  previous: { readonly edge: RenderGraphEdge; readonly participation: FlowRenderParticipation },
  current: { readonly edge: RenderGraphEdge; readonly participation: FlowRenderParticipation },
): boolean {
  const previousParticipation = previous.participation;
  const currentParticipation = current.participation;
  if ((previousParticipation.environment ?? "") !== (currentParticipation.environment ?? "")) return false;
  if (previousParticipation.interactionId === currentParticipation.interactionId) {
    return currentParticipation.physicalOrder === (previousParticipation.physicalOrder ?? -1) + 1
      && currentParticipation.physicalContinuousFromPrevious === true;
  }
  return currentParticipation.ordinal === previousParticipation.ordinal + 1
    && renderTraversalEnd(previous.edge, previousParticipation) === renderTraversalStart(current.edge, currentParticipation);
}

function renderTraversalStart(edge: RenderGraphEdge, participation: FlowRenderParticipation): string {
  return participation.traversalDirection === "forward" ? edge.source : edge.target;
}

function renderTraversalEnd(edge: RenderGraphEdge, participation: FlowRenderParticipation): string {
  return participation.traversalDirection === "forward" ? edge.target : edge.source;
}

function compareParticipation(left: FlowRenderParticipation, right: FlowRenderParticipation): number {
  return left.flowId.localeCompare(right.flowId)
    || (left.playbackOrder ?? left.ordinal) - (right.playbackOrder ?? right.ordinal)
    || left.interactionId.localeCompare(right.interactionId);
}
