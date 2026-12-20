export type FlowTraversalDirection = "forward" | "reverse";

const flowClassPrefix = "archinsight-flow-";
const flowStepClassPrefix = "archinsight-flow-step-";

export function flowClassToken(flowId: string): string {
  return `${flowClassPrefix}${encodeFlowId(flowId)}`;
}

export function flowStepClassToken(
  flowId: string,
  ordinal: number,
  traversalDirection: FlowTraversalDirection,
): string {
  return `${flowStepClassPrefix}${encodeFlowId(flowId)}-${ordinal}-${traversalDirection}`;
}

export function parseFlowClassToken(token: string): string | undefined {
  if (!token.startsWith(flowClassPrefix) || token.startsWith(flowStepClassPrefix)) return undefined;
  return decodeFlowId(token.slice(flowClassPrefix.length));
}

export function parseFlowStepClassToken(token: string): {
  readonly flowId: string;
  readonly ordinal: number;
  readonly traversalDirection: FlowTraversalDirection;
} | undefined {
  if (!token.startsWith(flowStepClassPrefix)) return undefined;
  const match = /^(.*)-(\d+)-(forward|reverse)$/.exec(token.slice(flowStepClassPrefix.length));
  if (match === null) return undefined;
  const [encodedFlowId, encodedOrdinal, encodedDirection] = match.slice(1);
  if (encodedFlowId === undefined || encodedOrdinal === undefined || encodedDirection === undefined) return undefined;
  const flowId = decodeFlowId(encodedFlowId);
  const ordinal = Number(encodedOrdinal);
  if (flowId === undefined || !Number.isSafeInteger(ordinal) || ordinal < 1) return undefined;
  return { flowId, ordinal, traversalDirection: encodedDirection as FlowTraversalDirection };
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
