import type { FlowSequenceDiagram } from '@insight/language/diagram-viewer-runtime';

export function filterFlowDiagrams(
  flows: readonly FlowSequenceDiagram[],
  filter: string,
): readonly FlowSequenceDiagram[] {
  const query = filter.trim().toLocaleLowerCase();
  if (query.length === 0) return flows;
  return flows.filter((flow) => [flow.id, flow.title, flow.description, flow.sourceIdentity]
    .some((value) => value?.toLocaleLowerCase().includes(query) === true));
}

export function selectFlowDiagrams(
  flows: readonly FlowSequenceDiagram[],
  flowIds: readonly string[] | undefined,
): readonly FlowSequenceDiagram[] {
  if (flowIds === undefined) return flows;
  const selected = new Set(flowIds);
  return flows.filter(({ id }) => selected.has(id));
}
