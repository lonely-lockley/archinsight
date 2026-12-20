import type {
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
  if (flows.length === 0 || (graph.edges.length === 0 && options.includeObservedOnly !== true)) {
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

  for (const [index, edge] of edges.entries()) {
    for (const item of result.flowParticipationsByDeploymentEdge?.[edge.edge.id] ?? []) {
      const flow = flowsById.get(item.flowId);
      const interaction = interactionsById.get(item.interactionId);
      if (flow === undefined || interaction === undefined) continue;
      edges[index] = withFlowParticipation(edges[index]!, renderParticipation(flow.sourceIdentity, interaction, item));
    }
  }

  for (const flow of flows) {
    for (const interaction of flow.interactions) {
      if (interaction.conformance === "local" || interaction.conformance === "unresolved") continue;
      const participation = renderParticipation(flow.sourceIdentity, interaction, {
        flowId: flow.id,
        interactionId: interaction.id,
        ordinal: interaction.ordinal,
        traversalDirection: interaction.traversalDirection,
      });
      const matchedIndexes = interaction.matchedEdgeIds.flatMap((id) => edgesByLogicalId.get(id) ?? []);
      if (matchedIndexes.length > 0) {
        for (const index of new Set(matchedIndexes)) {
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

  return { ...graph, elements, externalElements: [...externalElements], edges: edges.map((edge) => edge.flowParticipations === undefined
    ? edge
    : { ...edge, flowParticipations: [...edge.flowParticipations].sort(compareParticipation) }) };
}

function renderParticipation(
  sourceIdentity: string,
  interaction: LinkedFlowInteraction,
  participation: Pick<FlowRenderParticipation, "flowId" | "interactionId" | "ordinal" | "traversalDirection">,
): FlowRenderParticipation {
  return {
    ...participation,
    sourceIdentity,
    conformance: interaction.conformance,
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
  if (edge.flowParticipations?.some((item) => item.interactionId === participation.interactionId) === true) {
    return edge;
  }
  return { ...edge, flowParticipations: [...(edge.flowParticipations ?? []), participation] };
}

function compareParticipation(left: FlowRenderParticipation, right: FlowRenderParticipation): number {
  return left.flowId.localeCompare(right.flowId)
    || left.ordinal - right.ordinal
    || left.interactionId.localeCompare(right.interactionId);
}
