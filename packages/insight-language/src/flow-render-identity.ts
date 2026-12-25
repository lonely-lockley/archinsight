import type { FlowInfrastructureRoute, FlowRenderRoute, LinkedFlowInteraction, LinkedFlowParticipant } from "./contracts.js";
import { linkedOpaqueId } from "./linked-edge-id.js";
import type { FlowSequenceDiagram, FlowSequenceStep } from "./flow-sequence.js";

export type FlowTraversalDirection = "forward" | "reverse";

const flowClassPrefix = "archinsight-flow-";
const flowStepClassPrefix = "archinsight-flow-step-";
const flowRouteClassPrefix = "archinsight-flow-route-";
const flowImpactClassPrefix = "archinsight-impact-route-";

export function flowRouteId(
  interaction: LinkedFlowInteraction,
  participants: ReadonlyMap<string, LinkedFlowParticipant>,
): string {
  const left = participants.get(interaction.left)?.deploymentUse;
  const right = participants.get(interaction.right)?.deploymentUse;
  return linkedOpaqueId("route", [
    interaction.conformance,
    interaction.operator,
    interaction.type,
    interaction.traversalDirection,
    left?.ownerElementId ?? interaction.left,
    left?.selector,
    right?.ownerElementId ?? interaction.right,
    right?.selector,
    ...interaction.matchedEdgeIds,
  ]);
}

export function flowClassToken(flowId: string): string {
  return `${flowClassPrefix}${encodeFlowId(flowId)}`;
}

export function flowStepClassToken(
  flowId: string,
  ordinal: number,
  traversalDirection: FlowTraversalDirection,
  playbackOrder?: number,
  playbackContinuousFromPrevious = false,
): string {
  const playback = playbackOrder === undefined
    ? ""
    : `-${playbackOrder}-${playbackContinuousFromPrevious ? "continuous" : "jump"}`;
  return `${flowStepClassPrefix}${encodeFlowId(flowId)}-${ordinal}-${traversalDirection}${playback}`;
}

export function parseFlowClassToken(token: string): string | undefined {
  if (!token.startsWith(flowClassPrefix) || token.startsWith(flowStepClassPrefix)
      || token.startsWith(flowRouteClassPrefix)) return undefined;
  return decodeFlowId(token.slice(flowClassPrefix.length));
}

export function parseFlowStepClassToken(token: string): {
  readonly flowId: string;
  readonly ordinal: number;
  readonly traversalDirection: FlowTraversalDirection;
  readonly playbackOrder?: number;
  readonly playbackContinuousFromPrevious?: boolean;
} | undefined {
  if (!token.startsWith(flowStepClassPrefix)) return undefined;
  const match = /^(.*)-(\d+)-(forward|reverse)(?:-(\d+)-(continuous|jump))?$/.exec(token.slice(flowStepClassPrefix.length));
  if (match === null) return undefined;
  const [encodedFlowId, encodedOrdinal, encodedDirection, encodedPlaybackOrder, encodedContinuity] = match.slice(1);
  if (encodedFlowId === undefined || encodedOrdinal === undefined || encodedDirection === undefined) return undefined;
  const flowId = decodeFlowId(encodedFlowId);
  const ordinal = Number(encodedOrdinal);
  if (flowId === undefined || !Number.isSafeInteger(ordinal) || ordinal < 1) return undefined;
  const playbackOrder = encodedPlaybackOrder === undefined ? undefined : Number(encodedPlaybackOrder);
  if (playbackOrder !== undefined && (!Number.isSafeInteger(playbackOrder) || playbackOrder < 1)) return undefined;
  return {
    flowId,
    ordinal,
    traversalDirection: encodedDirection as FlowTraversalDirection,
    ...(playbackOrder === undefined ? {} : {
      playbackOrder,
      playbackContinuousFromPrevious: encodedContinuity === "continuous",
    }),
  };
}

export function flowRouteClassToken(route: FlowRenderRoute, edgeIndex: number): string {
  const environment = route.environment === undefined ? "" : encodeFlowId(route.environment);
  return `${flowRouteClassPrefix}${route.routeId}.${edgeIndex}.${route.traversalDirection}.${route.physicalOrder ?? ""}.${route.physicalContinuousFromPrevious ? 1 : 0}.${environment}`;
}

export function parseFlowRouteClassToken(token: string): (FlowRenderRoute & { readonly edgeIndex: number }) | undefined {
  if (!token.startsWith(flowRouteClassPrefix)) return undefined;
  const [routeId, order, traversalDirection, physical, continuous, encodedEnvironment, extra] =
    token.slice(flowRouteClassPrefix.length).split(".");
  if (routeId === undefined || order === undefined || encodedEnvironment === undefined || extra !== undefined
      || (traversalDirection !== "forward" && traversalDirection !== "reverse")
      || !/^route-[0-9a-f]{32}$/.test(routeId)
      || (continuous !== "0" && continuous !== "1")) return undefined;
  const edgeIndex = Number(order);
  const physicalOrder = physical === "" ? undefined : Number(physical);
  if (!Number.isSafeInteger(edgeIndex) || edgeIndex < 0
      || (physicalOrder !== undefined && (!Number.isSafeInteger(physicalOrder) || physicalOrder < 1))) return undefined;
  const environment = encodedEnvironment === "" ? undefined : decodeFlowId(encodedEnvironment);
  if (encodedEnvironment !== "" && environment === undefined) return undefined;
  return {
    routeId, edgeIndex, traversalDirection,
    ...(environment === undefined ? {} : { environment }),
    ...(physicalOrder === undefined ? {} : {
      physicalOrder,
      physicalContinuousFromPrevious: continuous === "1",
    }),
  };
}

export function flowImpactClassToken(route: FlowInfrastructureRoute): string {
  const environment = route.environment === undefined ? "" : encodeFlowId(route.environment);
  return `${flowImpactClassPrefix}${route.routeId}.${route.kind}.${environment}.${route.evidencePath.map(encodeFlowId).join(".")}`;
}

export function parseFlowImpactClassToken(token: string): FlowInfrastructureRoute | undefined {
  if (!token.startsWith(flowImpactClassPrefix)) return undefined;
  const [routeId, kind, encodedEnvironment, ...encodedPath] = token.slice(flowImpactClassPrefix.length).split(".");
  if (routeId === undefined || !/^route-[0-9a-f]{32}$/.test(routeId)
      || (kind !== "route" && kind !== "placement" && kind !== "use") || encodedEnvironment === undefined) return undefined;
  const environment = encodedEnvironment === "" ? undefined : decodeFlowId(encodedEnvironment);
  const evidencePath = encodedPath.map(decodeFlowId);
  if ((encodedEnvironment !== "" && environment === undefined) || evidencePath.length === 0
      || !evidencePath.every((id): id is string => id !== undefined)) return undefined;
  return { routeId, kind, evidencePath, ...(environment === undefined ? {} : { environment }) };
}

type SequenceRouteStep = { readonly flow: FlowSequenceDiagram; readonly step: FlowSequenceStep };
const sequenceRoutes = new WeakMap<readonly FlowSequenceDiagram[], ReadonlyMap<string, readonly SequenceRouteStep[]>>();

export function sequenceStepsForRoute(flows: readonly FlowSequenceDiagram[], routeId: string): readonly SequenceRouteStep[] {
  let index = sequenceRoutes.get(flows);
  if (index === undefined) {
    const byRoute = new Map<string, SequenceRouteStep[]>();
    for (const flow of flows) {
      for (const step of flow.steps) {
        if (step.routeId === undefined) continue;
        const values = byRoute.get(step.routeId) ?? [];
        values.push({ flow, step });
        byRoute.set(step.routeId, values);
      }
    }
    index = byRoute;
    sequenceRoutes.set(flows, index);
  }
  return index.get(routeId) ?? [];
}

export function hasEdgeFlows(classes: Iterable<string>): boolean {
  for (const token of classes) {
    if (parseFlowClassToken(token) !== undefined || parseFlowRouteClassToken(token) !== undefined) return true;
  }
  return false;
}

export function flowIdsForEdge(classes: Iterable<string>, flows: readonly FlowSequenceDiagram[]): readonly string[] {
  const found = new Set<string>();
  const routes = new Set<string>();
  for (const token of classes) {
    const flowId = parseFlowClassToken(token);
    if (flowId !== undefined) found.add(flowId);
    const route = parseFlowRouteClassToken(token);
    if (route !== undefined) routes.add(route.routeId);
  }
  for (const routeId of routes) {
    for (const { flow } of sequenceStepsForRoute(flows, routeId)) found.add(flow.id);
  }
  return [...found];
}

export interface FlowPlaybackOrderInput {
  readonly ordinal: number;
  readonly edgeIndex: number;
  readonly source: string;
  readonly target: string;
  readonly traversalDirection: FlowTraversalDirection;
  readonly environment?: string;
  readonly physicalOrder?: number;
  readonly physicalContinuousFromPrevious?: boolean;
}

export function orderFlowPlayback<T extends FlowPlaybackOrderInput>(occurrences: readonly T[]): readonly (T & {
  readonly playbackOrder: number;
  readonly playbackContinuousFromPrevious: boolean;
})[] {
  const sorted = [...occurrences].sort((a, b) => a.ordinal - b.ordinal
    || (a.physicalOrder ?? Number.MAX_SAFE_INTEGER) - (b.physicalOrder ?? Number.MAX_SAFE_INTEGER)
    || (a.environment ?? "").localeCompare(b.environment ?? "")
    || a.edgeIndex - b.edgeIndex);
  const previousByEnvironment = new Map<string, T>();
  let playbackOrder = 0;
  let previousPhase: T | undefined;
  return sorted.map((occurrence) => {
    if (previousPhase === undefined || occurrence.ordinal !== previousPhase.ordinal
        || occurrence.physicalOrder !== previousPhase.physicalOrder) {
      playbackOrder++;
      previousPhase = occurrence;
    }
    const environment = occurrence.environment ?? "";
    const previous = previousByEnvironment.get(environment);
    previousByEnvironment.set(environment, occurrence);
    return {
      ...occurrence,
      playbackOrder,
      playbackContinuousFromPrevious: previous !== undefined && occurrencesConnect(previous, occurrence),
    };
  });
}

function occurrencesConnect(previous: FlowPlaybackOrderInput, current: FlowPlaybackOrderInput): boolean {
  if (previous.ordinal === current.ordinal) {
    return current.physicalOrder === (previous.physicalOrder ?? -1) + 1
      && current.physicalContinuousFromPrevious === true;
  }
  const end = previous.traversalDirection === "forward" ? previous.target : previous.source;
  const start = current.traversalDirection === "forward" ? current.source : current.target;
  return current.ordinal === previous.ordinal + 1 && end === start;
}

function encodeFlowId(flowId: string): string {
  return Array.from(flowId, (value) => value.codePointAt(0)?.toString(16) ?? "").join("-");
}

function decodeFlowId(value: string): string | undefined {
  if (!/^[0-9a-f]+(?:-[0-9a-f]+)*$/i.test(value)) return undefined;
  try {
    return value.split("-").map((part) => String.fromCodePoint(Number.parseInt(part, 16))).join("");
  } catch {
    return undefined;
  }
}
