import type {
  LinkedElement,
  LinkedFlow,
  LinkedFlowInteraction,
  LinkedFlowBodyItem,
  LinkedFlowParticipant,
  LinkProjectResult,
  ResolvedPresentation,
  SourceLocation,
} from "./contracts.js";
import { resolveExplicitIcon, resolveTechnologyIcon } from "@archinsight/icons";
import { presentationText } from "./presentation-resolver.js";

export interface FlowSequenceParticipantTheme {
  readonly fill: string;
  readonly stroke: string;
  readonly text: string;
}

export interface FlowSequenceParticipantCard {
  readonly title: string;
  readonly name: string;
  readonly subtitle?: string;
  readonly description?: string;
  readonly iconId?: string;
  readonly light: FlowSequenceParticipantTheme;
  readonly dark: FlowSequenceParticipantTheme;
}

export interface FlowSequenceParticipant {
  readonly id: string;
  readonly localId: string;
  readonly label: string;
  readonly kind: "imported" | "local" | "unresolved";
  readonly type: string;
  readonly elementId?: string;
  readonly declaration?: SourceLocation;
  readonly attributes: Readonly<Record<string, readonly string[]>>;
  readonly card?: FlowSequenceParticipantCard;
}

export interface FlowSequenceStep {
  readonly id: string;
  readonly ordinal: number;
  readonly source: string;
  readonly target: string;
  /** @deprecated Use codeSymbol for the rendered interaction title. */
  readonly label: string;
  readonly codeSymbol?: string;
  readonly codeSource?: string;
  readonly description?: string;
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

export type FlowSequenceBodyItem =
  | { readonly kind: "interaction"; readonly stepId: string }
  | FlowSequenceGroup
  | FlowSequenceLoop
  | FlowSequenceCondition
  | FlowSequenceReference;

export interface FlowSequenceGroup {
  readonly kind: "group";
  readonly id: string;
  readonly label: string;
  readonly body: readonly FlowSequenceBodyItem[];
}

export interface FlowSequenceLoop {
  readonly kind: "loop";
  readonly id: string;
  readonly label: string;
  readonly body: readonly FlowSequenceBodyItem[];
}

export interface FlowSequenceConditionBranch {
  readonly kind: "if" | "else-if" | "else";
  readonly id: string;
  readonly label: string;
  readonly body: readonly FlowSequenceBodyItem[];
}

export interface FlowSequenceCondition {
  readonly kind: "condition";
  readonly id: string;
  readonly branches: readonly FlowSequenceConditionBranch[];
}

export interface FlowSequenceReference {
  readonly kind: "reference";
  readonly id: string;
  readonly targetFlowId: string;
  readonly title: string;
  readonly resolved: boolean;
  readonly declaration?: SourceLocation;
}

export interface FlowSequenceBacklink {
  readonly flowId: string;
  readonly title: string;
  readonly declaration?: SourceLocation;
}

export interface FlowSequenceDiagram {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly sourceIdentity: string;
  readonly declaration?: SourceLocation;
  readonly participants: readonly FlowSequenceParticipant[];
  readonly steps: readonly FlowSequenceStep[];
  readonly body?: readonly FlowSequenceBodyItem[];
  readonly referencedBy?: readonly FlowSequenceBacklink[];
}

export function flowSequenceDiagrams(result: LinkProjectResult): readonly FlowSequenceDiagram[] {
  const index = flowSequenceIndex(result);
  return result.flows.map((flow) => projectFlowSequence(result, flow, index));
}

export function flowSequenceDiagram(
  result: LinkProjectResult,
  flowId: string,
): FlowSequenceDiagram | undefined {
  const index = flowSequenceIndex(result);
  const flow = index.flowsById.get(flowId);
  if (flow === undefined) return undefined;
  return projectFlowSequence(result, flow, index);
}

interface FlowSequenceIndex {
  readonly flowsById: ReadonlyMap<string, LinkedFlow>;
  readonly elementsById: ReadonlyMap<string, LinkedElement>;
  readonly referencedByFlowId: ReadonlyMap<string, readonly LinkedFlow[]>;
}

function flowSequenceIndex(result: LinkProjectResult): FlowSequenceIndex {
  const flowsById = new Map(result.flows.map((flow) => [flow.id, flow]));
  const references = new Map<string, Map<string, LinkedFlow>>();
  for (const flow of result.flows) {
    visitFlowReferences(flow.body, (targetFlowId) => {
      if (targetFlowId === flow.id || !flowsById.has(targetFlowId)) return;
      const referencingFlows = references.get(targetFlowId) ?? new Map<string, LinkedFlow>();
      referencingFlows.set(flow.id, flow);
      references.set(targetFlowId, referencingFlows);
    });
  }
  return {
    flowsById,
    elementsById: new Map(result.elements.map((element) => [element.id, element])),
    referencedByFlowId: new Map([...references].map(([flowId, referencingFlows]) => [flowId, [...referencingFlows.values()]])),
  };
}

function visitFlowReferences(
  body: readonly LinkedFlowBodyItem[],
  visit: (targetFlowId: string) => void,
): void {
  for (const item of body) {
    if (item.kind === "reference") {
      if (item.resolved) visit(item.targetFlowId);
      continue;
    }
    if (item.kind === "group" || item.kind === "loop") {
      visitFlowReferences(item.body, visit);
      continue;
    }
    if (item.kind === "condition") {
      for (const branch of item.branches) visitFlowReferences(branch.body, visit);
    }
  }
}

function projectFlowSequence(
  result: LinkProjectResult,
  flow: LinkedFlow,
  index: FlowSequenceIndex,
): FlowSequenceDiagram {
  const participants: FlowSequenceParticipant[] = flow.participants.map((participant) => {
    const element = index.elementsById.get(participant.elementId ?? "");
    const card = participantCard(result, participant, element);
    const declaration = element?.declaration ?? participant.declaration;
    return {
      id: participant.id,
      localId: participant.localId,
      label: card.name,
      kind: participant.kind,
      type: participant.type,
      ...(participant.elementId === undefined ? {} : { elementId: participant.elementId }),
      ...(declaration === undefined ? {} : { declaration }),
      attributes: participant.attributes,
      card,
    };
  });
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
        card: unresolvedParticipantCard(label),
      });
    }
  }
  const steps = flow.interactions.map((interaction): FlowSequenceStep => ({
    id: interaction.id,
    ordinal: interaction.ordinal,
    source: interaction.traversalSource,
    target: interaction.traversalTarget,
    label: interactionLabel(interaction),
    ...optionalStepText("codeSymbol", interaction.attributes.codeSymbol?.[0]),
    ...optionalStepText("codeSource", interaction.attributes.codeSource?.[0]),
    ...optionalStepText("description", interaction.attributes.description?.[0]),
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
  const stepIds = new Set(steps.map(({ id }) => id));
  const referencedBy = (index.referencedByFlowId.get(flow.id) ?? []).map((referencingFlow): FlowSequenceBacklink => ({
    flowId: referencingFlow.id,
    title: referencingFlow.attributes.name?.[0] ?? referencingFlow.id,
    ...(referencingFlow.declaration === undefined ? {} : { declaration: referencingFlow.declaration }),
  }));
  return {
    id: flow.id,
    title: flow.attributes.name?.[0] ?? flow.id,
    ...(flow.attributes.description?.[0] === undefined ? {} : { description: flow.attributes.description[0] }),
    sourceIdentity: flow.sourceIdentity,
    ...(flow.declaration === undefined ? {} : { declaration: flow.declaration }),
    participants,
    steps,
    body: sequenceBody(flow.body, index.flowsById, stepIds),
    ...(referencedBy.length === 0 ? {} : { referencedBy }),
  };
}

function sequenceBody(
  body: readonly LinkedFlowBodyItem[],
  flowsById: ReadonlyMap<string, LinkedFlow>,
  stepIds: ReadonlySet<string>,
): readonly FlowSequenceBodyItem[] {
  return body.flatMap((item): readonly FlowSequenceBodyItem[] => {
    if (item.kind === "interaction") {
      return stepIds.has(item.interactionId) ? [{ kind: "interaction", stepId: item.interactionId }] : [];
    }
    if (item.kind === "group" || item.kind === "loop") {
      return [{ kind: item.kind, id: item.id, label: item.label, body: sequenceBody(item.body, flowsById, stepIds) }];
    }
    if (item.kind === "condition") {
      return [{
        kind: "condition",
        id: item.id,
        branches: item.branches.map((branch) => ({
          kind: branch.kind,
          id: branch.id,
          label: branch.label,
          body: sequenceBody(branch.body, flowsById, stepIds),
        })),
      }];
    }
    const target = flowsById.get(item.targetFlowId);
    return [{
      kind: "reference",
      id: item.id,
      targetFlowId: item.targetFlowId,
      title: target?.attributes.name?.[0] ?? item.targetFlowId,
      resolved: item.resolved,
      ...(target?.declaration === undefined ? {} : { declaration: target.declaration }),
    }];
  });
}

function participantCard(
  result: LinkProjectResult,
  participant: LinkedFlowParticipant,
  element: LinkedElement | undefined,
): FlowSequenceParticipantCard {
  const presentation = result.presentations[participant.type]
    ?? result.presentations.Element
    ?? emptyPresentation;
  const attributes = participant.attributes;
  return {
    title: participant.constructor,
    name: presentationText(presentation, "header", attributes)
      ?? attributes.name?.[0]
      ?? participant.localId,
    ...optionalCardText("subtitle", presentationText(presentation, "subtitle", attributes)),
    ...optionalCardText("description", presentationText(presentation, "body", attributes)),
    ...optionalIcon(iconId(element, attributes)),
    light: participantTheme(presentation, "light", element),
    dark: participantTheme(presentation, "dark", element),
  };
}

function unresolvedParticipantCard(name: string): FlowSequenceParticipantCard {
  return {
    title: "unresolved",
    name,
    light: { fill: "#999999", stroke: "#f4f4f4", text: "#f4f4f4" },
    dark: { fill: "#737C67", stroke: "#2e2e2e", text: "#f4f4f4" },
  };
}

function participantTheme(
  presentation: ResolvedPresentation,
  theme: "light" | "dark",
  element: LinkedElement | undefined,
): FlowSequenceParticipantTheme {
  const values = presentation.sections[theme] ?? {};
  const annotationFill = element?.annotations?.some(({ name }) => name === "planned") === true
    ? "#0e8006"
    : element?.annotations?.some(({ name }) => name === "deprecated") === true
      ? "#a80808"
      : undefined;
  const fallback = theme === "dark"
    ? { fill: "#5A189A", stroke: "#2e2e2e", text: "#f4f4f4" }
    : { fill: "#438dd5", stroke: "#f4f4f4", text: "#f4f4f4" };
  return {
    fill: annotationFill ?? unquoted(values.fill ?? fallback.fill),
    stroke: unquoted(values.stroke ?? fallback.stroke),
    text: unquoted(values.text ?? fallback.text),
  };
}

function iconId(
  element: LinkedElement | undefined,
  attributes: Readonly<Record<string, readonly string[]>>,
): string | undefined {
  const explicit = element?.annotations?.find(({ name }) => name === "icon");
  if (explicit !== undefined) {
    const resolution = resolveExplicitIcon(explicit.value ?? "");
    return resolution.status === "resolved" ? resolution.id : undefined;
  }
  return resolveTechnologyIcon(attributes.technology ?? [])?.id;
}

function optionalCardText(
  field: "subtitle" | "description",
  value: string | undefined,
): Partial<Pick<FlowSequenceParticipantCard, "subtitle" | "description">> {
  return value === undefined ? {} : { [field]: value };
}

function optionalIcon(icon: string | undefined): Pick<FlowSequenceParticipantCard, "iconId"> | object {
  return icon === undefined ? {} : { iconId: icon };
}

function unquoted(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith("\"") && trimmed.endsWith("\"") ? trimmed.slice(1, -1) : trimmed;
}

const emptyPresentation: ResolvedPresentation = {
  name: "Element",
  assignments: {},
  sections: {},
};

function interactionLabel(interaction: LinkedFlowInteraction): string {
  return interaction.attributes.codeSymbol?.[0] ?? "";
}

function optionalStepText(
  field: "codeSymbol" | "codeSource" | "description",
  value: string | undefined,
): Partial<Pick<FlowSequenceStep, "codeSymbol" | "codeSource" | "description">> {
  return value === undefined ? {} : { [field]: value };
}
