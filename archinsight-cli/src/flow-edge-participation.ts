import {
  flowIndex as participationIndex,
  renderedEdgeFlowParticipations,
  type FlowDeploymentParticipation,
  type FlowEdgeParticipation,
  type FlowRenderParticipation,
  type LinkedEdge,
  type LinkedFlow,
  type LinkedFlowInteraction,
  type LinkProjectResult,
  type RenderGraph,
  type RenderGraphEdge,
  type SourceLocation,
} from "@insight/language";
import { CliError } from "./cli-error.js";

export interface FlowEdgeParticipationReport {
  readonly schemaVersion: "flow-edge-participation.v1";
  readonly edge: FlowEdgeDescriptor;
  readonly occurrences?: readonly FlowEdgeOccurrence[];
  readonly flows: readonly FlowEdgeFlow[];
}

export interface FlowEdgeDescriptor {
  readonly id: string;
  readonly kind: "logical" | "deployment" | "rendered";
  readonly sourceElement: string;
  readonly targetElement: string;
  readonly operator: string;
  readonly type: string;
  readonly sourceIdentity: string;
  readonly declaration?: SourceLocation;
}

export interface FlowEdgeOccurrence {
  readonly source: string;
  readonly target: string;
  readonly derived: boolean;
  readonly projected: boolean;
  readonly environments: readonly string[];
}

export interface FlowEdgeFlow {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly sourceIdentity: string;
  readonly declaration?: SourceLocation;
  readonly interactions: readonly FlowEdgeInteraction[];
}

export interface FlowEdgeInteraction {
  readonly interactionId: string;
  readonly ordinal: number;
  readonly traversalDirection: "forward" | "reverse";
  readonly conformance: LinkedFlowInteraction["conformance"];
  readonly environment?: string;
  readonly logicalEdgeId?: string;
  readonly deploymentEdgeId?: string;
  readonly physicalOrder?: number;
  readonly physicalTraversalDirection?: "forward" | "reverse";
  readonly physicalContinuousFromPrevious?: boolean;
}

export function graphWithFlowCounts(result: LinkProjectResult, graph: RenderGraph): RenderGraph {
  const routesByEdge = new Map<string, Set<string>>();
  for (const { edge, flowRoutes } of graph.edges) {
    if (flowRoutes === undefined) continue;
    const routes = routesByEdge.get(edge.id) ?? new Set<string>();
    for (const { routeId } of flowRoutes) routes.add(routeId);
    routesByEdge.set(edge.id, routes);
  }
  const countsByEdge = new Map<string, number>();
  const countsByRouteSet = new Map<string, number>();
  for (const [edgeId, routes] of routesByEdge) {
    const key = [...routes].sort().join("\0");
    let count = countsByRouteSet.get(key);
    if (count === undefined) {
      const flows = new Set<string>();
      for (const route of routes) {
        for (const { flow } of participationIndex(result).routeSteps(route)) flows.add(flow.id);
      }
      count = flows.size;
      countsByRouteSet.set(key, count);
    }
    countsByEdge.set(edgeId, count);
  }
  return {
    ...graph,
    edges: graph.edges.map(({ flowRoutes, ...occurrence }) => ({ ...occurrence, flowCount: countsByEdge.get(occurrence.edge.id) ?? 0 })),
  };
}

export function flowEdgeParticipationReports(
  result: LinkProjectResult,
  edgeIds: readonly string[],
  scope?: { readonly graph: RenderGraph; readonly description: string },
): readonly FlowEdgeParticipationReport[] {
  const requested = new Set(edgeIds);
  const lookup = participationIndex(result);
  const known = new Map(result.edges.filter(({ id }) => requested.has(id)).map((edge) => [edge.id, edge]));
  for (const id of requested) {
    const synthetic = lookup.syntheticEdges.get(id);
    if (synthetic !== undefined) known.set(id, synthetic);
  }
  const visible = new Map<string, RenderGraphEdge[]>();
  for (const occurrence of scope?.graph.edges ?? []) {
    const id = occurrence.edge.id;
    if (!requested.has(id)) continue;
    const occurrences = visible.get(id) ?? [];
    occurrences.push(occurrence);
    visible.set(id, occurrences);
  }
  const unknown = [...requested].filter((id) => !known.has(id) && !visible.has(id));
  const outside = scope === undefined ? [] : [...requested].filter((id) => known.has(id) && !visible.has(id));
  if (unknown.length > 0 || outside.length > 0) {
    const quoted = (ids: readonly string[]) => ids.map((id) => `'${id}'`).join(", ");
    const messages = [];
    if (unknown.length > 0) messages.push(`Unknown edge ids ${quoted(unknown)}`);
    if (outside.length > 0) messages.push(`Edge ids ${quoted(outside)} outside the selected diagram scope (${scope?.description})`);
    throw new CliError(messages.join(". "), unknown.length > 0 ? "EDGE_NOT_FOUND" : "EDGE_OUTSIDE_SCOPE");
  }
  const index = flowIndex(result.flows);
  return [...requested].map((id) => scope === undefined
    ? exactFlowEdgeParticipation(lookup, known.get(id)!, index)
    : scopedFlowEdgeParticipation(result, visible.get(id)!, index));
}

function exactFlowEdgeParticipation(
  lookup: ReturnType<typeof participationIndex>,
  edge: LinkedEdge,
  index: FlowIndex,
): FlowEdgeParticipationReport {
  const edgeId = edge.id;
  const deploymentParticipations = lookup.participationsOnDeploymentEdge(edgeId);
  const participations = deploymentParticipations.length === 0
    ? lookup.logicalSteps(edgeId).map(({ flow, interaction }) => logicalParticipation({
      flowId: flow.id,
      interactionId: interaction.id,
      ordinal: interaction.ordinal,
      traversalDirection: interaction.traversalDirection,
    }, index))
    : deploymentParticipations.map((item) => deploymentParticipation(item, index));
  return report(
    edge,
    edge.projected === true || lookup.syntheticEdges.has(edgeId) || deploymentParticipations.length > 0 ? "deployment" : "logical",
    participations,
    index.flowsById,
  );
}

function scopedFlowEdgeParticipation(
  result: LinkProjectResult,
  occurrences: readonly RenderGraphEdge[],
  index: FlowIndex,
): FlowEdgeParticipationReport {
  const edge = occurrences[0]!.edge;
  const participations = occurrences.flatMap((occurrence) =>
    renderedEdgeFlowParticipations(result, occurrence).map((item) => renderedParticipation(item, index, edge.id))
  );
  return {
    ...report(edge, renderedEdgeKind(occurrences), participations, index.flowsById),
    occurrences: occurrences.map((occurrence) => ({
      source: occurrence.source,
      target: occurrence.target,
      derived: occurrence.derived,
      projected: occurrence.projected,
      environments: [...new Set((occurrence.flowRoutes ?? occurrence.flowParticipations ?? []).flatMap(({ environment }) =>
        environment === undefined ? [] : [environment]
      ))].sort(),
    })).sort((left, right) => left.source.localeCompare(right.source) || left.target.localeCompare(right.target)),
  };
}

export function flowEdgeParticipationJson(reports: readonly FlowEdgeParticipationReport[]) {
  if (reports.length === 1) return reports[0]!;
  const flowDetails = new Map<string, Omit<FlowEdgeFlow, "interactions">>();
  const edges = reports.map(({ edge, occurrences, flows }) => ({
    edge,
    ...(occurrences === undefined ? {} : { occurrences }),
    flows: flows.map(({ interactions, ...flow }) => {
      flowDetails.set(flow.id, flow);
      return { flowId: flow.id, interactions };
    }),
  }));
  return {
    schemaVersion: "flow-edge-participation-batch.v1",
    flows: [...flowDetails.values()].sort((left, right) => left.id.localeCompare(right.id)),
    edges,
  };
}

export function formatFlowEdgeParticipation(report: FlowEdgeParticipationReport): string {
  const lines = [
    ["edge", report.edge.id, report.edge.kind, report.edge.sourceElement, report.edge.operator, report.edge.targetElement].join("\t"),
  ];
  for (const flow of report.flows) {
    if (flow.interactions.length === 0) {
      lines.push(["flow", flow.id, flow.name, flow.sourceIdentity].join("\t"));
      continue;
    }
    for (const interaction of flow.interactions) {
      lines.push([
        "flow",
        flow.id,
        flow.name,
        String(interaction.ordinal),
        interaction.traversalDirection,
        interaction.environment ?? "-",
        interaction.physicalOrder === undefined ? "-" : String(interaction.physicalOrder),
        flow.sourceIdentity,
      ].join("\t"));
    }
  }
  return `${lines.join("\n")}\n`;
}

interface FlowIndex {
  readonly flowsById: ReadonlyMap<string, LinkedFlow>;
  readonly interactionsById: ReadonlyMap<string, LinkedFlowInteraction>;
}

interface IndexedParticipation {
  readonly flowId: string;
  readonly interaction: FlowEdgeInteraction;
}

function flowIndex(flows: readonly LinkedFlow[]): FlowIndex {
  return {
    flowsById: new Map(flows.map((flow) => [flow.id, flow])),
    interactionsById: new Map(flows.flatMap((flow) =>
      flow.interactions.map((interaction) => [interaction.id, interaction] as const)
    )),
  };
}

function logicalParticipation(item: FlowEdgeParticipation, index: FlowIndex): IndexedParticipation {
  const interaction = requiredInteraction(item, index);
  return {
    flowId: item.flowId,
    interaction: {
      interactionId: item.interactionId,
      ordinal: item.ordinal,
      traversalDirection: item.traversalDirection,
      conformance: interaction.conformance,
    },
  };
}

function deploymentParticipation(item: FlowDeploymentParticipation, index: FlowIndex): IndexedParticipation {
  const interaction = requiredInteraction(item, index);
  return {
    flowId: item.flowId,
    interaction: {
      interactionId: item.interactionId,
      ordinal: item.ordinal,
      traversalDirection: item.traversalDirection,
      conformance: interaction.conformance,
      ...(item.environment === undefined ? {} : { environment: item.environment }),
      ...(item.logicalEdgeId === undefined ? {} : { logicalEdgeId: item.logicalEdgeId }),
      deploymentEdgeId: item.deploymentEdgeId,
      physicalOrder: item.physicalOrder,
      physicalTraversalDirection: item.physicalTraversalDirection,
      physicalContinuousFromPrevious: item.physicalContinuousFromPrevious,
    },
  };
}

function renderedParticipation(
  item: FlowRenderParticipation,
  index: FlowIndex,
  edgeId: string,
): IndexedParticipation {
  requiredInteraction(item, index);
  return {
    flowId: item.flowId,
    interaction: {
      interactionId: item.interactionId,
      ordinal: item.ordinal,
      traversalDirection: item.traversalDirection,
      conformance: item.conformance,
      ...(item.environment === undefined ? {} : { environment: item.environment }),
      ...(item.physicalOrder === undefined ? {} : {
        deploymentEdgeId: edgeId,
        physicalOrder: item.physicalOrder,
        physicalTraversalDirection: item.traversalDirection,
        physicalContinuousFromPrevious: item.physicalContinuousFromPrevious ?? false,
      }),
    },
  };
}

function requiredInteraction(
  item: Pick<FlowEdgeParticipation, "flowId" | "interactionId">,
  index: FlowIndex,
): LinkedFlowInteraction {
  const interaction = index.interactionsById.get(item.interactionId);
  if (interaction === undefined) {
    throw new CliError(
      `Flow participation for edge references unknown interaction '${item.interactionId}' in flow '${item.flowId}'`,
      "FLOW_INTERACTION_NOT_FOUND",
    );
  }
  return interaction;
}

function report(
  edge: LinkedEdge,
  kind: FlowEdgeDescriptor["kind"],
  participations: readonly IndexedParticipation[],
  flowsById: ReadonlyMap<string, LinkedFlow>,
): FlowEdgeParticipationReport {
  const byFlow = new Map<string, Map<string, FlowEdgeInteraction>>();
  for (const { flowId, interaction } of participations) {
    const values = byFlow.get(flowId) ?? new Map<string, FlowEdgeInteraction>();
    const key = participationIdentity(interaction);
    if (!values.has(key)) values.set(key, interaction);
    byFlow.set(flowId, values);
  }
  const flows = [...byFlow].sort(([left], [right]) => left.localeCompare(right)).map(([flowId, interactions]) => {
    const flow = flowsById.get(flowId);
    if (flow === undefined) throw new CliError(`Edge participation references unknown flow '${flowId}'`, "FLOW_NOT_FOUND");
    return {
      id: flow.id,
      name: flow.attributes.name?.[0] ?? flow.id,
      ...(flow.attributes.description?.[0] === undefined ? {} : { description: flow.attributes.description[0] }),
      sourceIdentity: flow.sourceIdentity,
      ...(flow.declaration === undefined ? {} : { declaration: flow.declaration }),
      interactions: [...interactions.values()].sort(compareInteractions),
    };
  });
  return {
    schemaVersion: "flow-edge-participation.v1",
    edge: {
      id: edge.id,
      kind,
      sourceElement: edge.source,
      targetElement: edge.target,
      operator: edge.operator,
      type: edge.type,
      sourceIdentity: edge.sourceIdentity,
      ...(edge.declaration === undefined ? {} : { declaration: edge.declaration }),
    },
    flows,
  };
}

function participationIdentity(interaction: FlowEdgeInteraction): string {
  return [
    interaction.interactionId,
    interaction.environment ?? "",
    interaction.physicalOrder ?? "",
    interaction.deploymentEdgeId ?? "",
  ].join("\0");
}

function compareInteractions(left: FlowEdgeInteraction, right: FlowEdgeInteraction): number {
  return left.ordinal - right.ordinal
    || (left.environment ?? "").localeCompare(right.environment ?? "")
    || (left.physicalOrder ?? Number.MAX_SAFE_INTEGER) - (right.physicalOrder ?? Number.MAX_SAFE_INTEGER)
    || left.interactionId.localeCompare(right.interactionId);
}

function renderedEdgeKind(occurrences: readonly RenderGraphEdge[]): FlowEdgeDescriptor["kind"] {
  return occurrences.some(({ projected }) => projected) ? "deployment" : "rendered";
}
