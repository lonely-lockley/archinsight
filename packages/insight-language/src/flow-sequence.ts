import type {
  LinkedFlowInteraction,
  LinkProjectResult,
  SourceLocation,
} from "./contracts.js";

export interface FlowSequenceParticipant {
  readonly id: string;
  readonly localId: string;
  readonly label: string;
  readonly kind: "imported" | "local" | "unresolved";
  readonly type: string;
  readonly elementId?: string;
  readonly declaration?: SourceLocation;
  readonly attributes: Readonly<Record<string, readonly string[]>>;
}

export interface FlowSequenceStep {
  readonly id: string;
  readonly ordinal: number;
  readonly source: string;
  readonly target: string;
  readonly label: string;
  readonly type: string;
  readonly operator: string;
  readonly authoredOperator: string;
  readonly traversalDirection: "forward" | "reverse";
  readonly asynchronous: boolean;
  readonly conformance: LinkedFlowInteraction["conformance"];
  readonly matchedEdgeIds: readonly string[];
  readonly declaration?: SourceLocation;
  readonly attributes: Readonly<Record<string, readonly string[]>>;
}

export interface FlowSequenceDiagram {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly sourceIdentity: string;
  readonly participants: readonly FlowSequenceParticipant[];
  readonly steps: readonly FlowSequenceStep[];
}

export function flowSequenceDiagrams(result: LinkProjectResult): readonly FlowSequenceDiagram[] {
  return result.flows.flatMap(({ id }) => {
    const diagram = flowSequenceDiagram(result, id);
    return diagram === undefined ? [] : [diagram];
  });
}

export function flowSequenceDiagram(
  result: LinkProjectResult,
  flowId: string,
): FlowSequenceDiagram | undefined {
  const flow = result.flows.find(({ id }) => id === flowId);
  if (flow === undefined) return undefined;
  const participants: FlowSequenceParticipant[] = flow.participants.map((participant) => ({
    id: participant.id,
    localId: participant.localId,
    label: participant.attributes.name?.[0] ?? participant.localId,
    kind: participant.kind,
    type: participant.type,
    ...(participant.elementId === undefined ? {} : { elementId: participant.elementId }),
    ...(participant.declaration === undefined ? {} : { declaration: participant.declaration }),
    attributes: participant.attributes,
  }));
  const participantIds = new Set(participants.map(({ id }) => id));
  for (const interaction of flow.interactions) {
    for (const [id, label] of [
      [interaction.left, interaction.authoredLeft],
      [interaction.right, interaction.authoredRight],
    ] as const) {
      if (participantIds.has(id)) continue;
      participantIds.add(id);
      participants.push({
        id,
        localId: label,
        label,
        kind: "unresolved",
        type: "Element",
        attributes: {},
      });
    }
  }
  const steps = flow.interactions.map((interaction): FlowSequenceStep => ({
    id: interaction.id,
    ordinal: interaction.ordinal,
    source: interaction.traversalSource,
    target: interaction.traversalTarget,
    label: interactionLabel(interaction),
    type: interaction.type,
    operator: interaction.operator,
    authoredOperator: interaction.authoredOperator,
    traversalDirection: interaction.traversalDirection,
    asynchronous: interaction.operator === "~>",
    conformance: interaction.conformance,
    matchedEdgeIds: interaction.matchedEdgeIds,
    ...(interaction.declaration === undefined ? {} : { declaration: interaction.declaration }),
    attributes: interaction.attributes,
  }));
  return {
    id: flow.id,
    title: flow.attributes.name?.[0] ?? flow.id,
    ...(flow.attributes.description?.[0] === undefined ? {} : { description: flow.attributes.description[0] }),
    sourceIdentity: flow.sourceIdentity,
    participants,
    steps,
  };
}

function interactionLabel(interaction: LinkedFlowInteraction): string {
  return interaction.attributes.call?.[0]
    ?? interaction.attributes.via?.[0]
    ?? interaction.attributes.description?.[0]
    ?? interaction.authoredOperator;
}
