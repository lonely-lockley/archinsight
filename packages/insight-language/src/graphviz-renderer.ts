import { resolveExplicitIcon, resolveTechnologyIcon } from '@archinsight/icons';
import type { LinkedElement, LinkProjectResult, RenderGraph } from './contracts.js';
import { flowSequenceProjector } from './flow-sequence.js';
import type { DiagramDiff } from './diagram-diff.js';
import {
  renderDiagramDiffGraphvizArtifactWithIconIds,
  renderDiagramDiffGraphvizWithIconIds,
  renderGraphvizArtifactWithIconIds,
  renderGraphvizWithIconIds,
  type GraphvizArtifact,
  type GraphvizIconIds,
  type RenderTheme,
} from './graphviz-renderer-core.js';

export type {
  GraphvizArtifact,
  GraphvizIconIds,
  GraphvizIconPlacement,
  RenderTheme,
} from './graphviz-renderer-core.js';

export function resolveGraphvizIconIds(result: LinkProjectResult): GraphvizIconIds {
  return Object.fromEntries(result.elements.flatMap((element) => {
    const id = resolveIcon(element, element.attributes);
    return id === undefined ? [] : [[element.id, id] as const];
  }));
}

function resolveIcon(element: LinkedElement | undefined, attributes: LinkedElement['attributes']): string | undefined {
  const explicit = element?.annotations?.find(({ name }) => name === 'icon');
  if (explicit !== undefined) {
    const resolution = resolveExplicitIcon(explicit.value ?? '');
    return resolution.status === 'resolved' ? resolution.id : undefined;
  }
  return resolveTechnologyIcon(attributes.technology ?? [])?.id;
}

export const { all: flowSequenceDiagrams, byId: flowSequenceDiagram } = flowSequenceProjector(resolveIcon);

export function renderGraphviz(
  result: LinkProjectResult,
  graph: RenderGraph,
  theme: RenderTheme = 'light',
): string {
  return renderGraphvizWithIconIds(result, graph, theme, resolveGraphvizIconIds(result));
}

export function renderGraphvizArtifact(
  result: LinkProjectResult,
  graph: RenderGraph,
  theme: RenderTheme = 'light',
): GraphvizArtifact {
  return renderGraphvizArtifactWithIconIds(result, graph, theme, resolveGraphvizIconIds(result));
}

export function renderDiagramDiffGraphviz(
  before: LinkProjectResult,
  after: LinkProjectResult,
  diff: DiagramDiff,
  theme: RenderTheme = 'light',
): string {
  return renderDiagramDiffGraphvizWithIconIds(
    before,
    after,
    diff,
    theme,
    resolveGraphvizIconIds(mergeIconSources(before, after)),
  );
}

export function renderDiagramDiffGraphvizArtifact(
  before: LinkProjectResult,
  after: LinkProjectResult,
  diff: DiagramDiff,
  theme: RenderTheme = 'light',
): GraphvizArtifact {
  return renderDiagramDiffGraphvizArtifactWithIconIds(
    before,
    after,
    diff,
    theme,
    resolveGraphvizIconIds(mergeIconSources(before, after)),
  );
}

function mergeIconSources(before: LinkProjectResult, after: LinkProjectResult): LinkProjectResult {
  const elements = new Map(before.elements.map((element) => [element.id, element]));
  for (const element of after.elements) elements.set(element.id, element);
  return { ...after, elements: [...elements.values()] };
}
