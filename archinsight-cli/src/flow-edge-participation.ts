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

export function exactFlowEdgeParticipation(
  result: LinkProjectResult,
  edgeId: string,
): FlowEdgeParticipationReport {
  const logical = result.edges.find(({ id }) => id === edgeId);
  const lookup = participationIndex(result);
  const deployment = lookup.syntheticEdges.get(edgeId);
  const edge = logical ?? deployment;
  if (edge === undefined) throw new CliError(`Edge '${edgeId}' is not declared in the linked project`, "EDGE_NOT_FOUND");
  const index = flowIndex(result.flows);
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
    edge.projected === true || deployment !== undefined || deploymentParticipations.length > 0 ? "deployment" : "logical",
    participations,
    index.flowsById,
  );
}

export function scopedFlowEdgeParticipation(
  result: LinkProjectResult,
  graph: RenderGraph,
  edgeId: string,
  scopeDescription: string,
): FlowEdgeParticipationReport {
  const occurrences = graph.edges.filter(({ edge }) => edge.id === edgeId);
  if (occurrences.length === 0) {
    const known = result.edges.some(({ id }) => id === edgeId) || participationIndex(result).syntheticEdges.has(edgeId);
    if (known) {
      throw new CliError(`Edge '${edgeId}' is outside the selected diagram scope (${scopeDescription})`, "EDGE_OUTSIDE_SCOPE");
    }
    throw new CliError(`Edge '${edgeId}' is not present in the selected diagram scope (${scopeDescription})`, "EDGE_NOT_FOUND");
  }
  const index = flowIndex(result.flows);
  const participations = occurrences.flatMap((occurrence) =>
    renderedEdgeFlowParticipations(result, occurrence).map((item) => renderedParticipation(item, index, edgeId))
  );
  const edge = occurrences[0]!.edge;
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
  const byFlow = new Map<string, FlowEdgeInteraction[]>();
  for (const participation of participations) {
    const values = byFlow.get(participation.flowId) ?? [];
    if (!values.some((candidate) => participationIdentity(candidate) === participationIdentity(participation.interaction))) {
      values.push(participation.interaction);
      byFlow.set(participation.flowId, values);
    }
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
      interactions: [...interactions].sort(compareInteractions),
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
