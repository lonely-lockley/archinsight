import type { DeploymentMode, FindPathMode, IsolateMode } from './diagram-quick-actions.js';
import type { DiagramMode } from './workspace-types.js';

export type DiagramTransitionSnapshot = {
  readonly diagramMode: DiagramMode;
  readonly result?: DiagramTransitionResult;
};

export type DiagramTransitionResult =
  | { readonly kind: 'drill'; readonly anchorId: string }
  | { readonly kind: 'isolate'; readonly anchorId: string }
  | { readonly kind: 'path'; readonly sourceId: string; readonly targetId: string }
  | { readonly kind: 'deployment'; readonly anchorId: string };

export type DiagramTransition =
  | { readonly kind: 'level'; readonly direction: 'forward' | 'backward' }
  | { readonly kind: 'drill' | 'isolate' | 'deployment'; readonly direction: 'forward' | 'backward'; readonly anchorIds: readonly string[] }
  | { readonly kind: 'path'; readonly direction: 'forward' | 'backward'; readonly anchorIds: readonly string[] };

export type DiagramTransitionRequest = {
  readonly id: number;
  readonly transition: DiagramTransition;
  readonly expiresAt?: number;
};

export type DiagramTransitionHistoryUpdate = {
  readonly history: readonly DiagramTransitionSnapshot[];
  readonly transition?: DiagramTransition;
};

const logicalLevels: Partial<Record<DiagramMode, number>> = {
  c1: 1,
  c2: 2,
  c3: 3,
  c4: 4
};

export function diagramTransitionSnapshot(
  diagramMode: DiagramMode,
  findPathMode: FindPathMode,
  isolateMode: IsolateMode,
  deploymentMode: DeploymentMode
): DiagramTransitionSnapshot {
  if (deploymentMode.status === 'showing-deployment') {
    return { diagramMode, result: { kind: 'deployment', anchorId: deploymentMode.elementId } };
  }
  if (isolateMode.status === 'showing-drill-down') {
    return { diagramMode, result: { kind: 'drill', anchorId: isolateMode.elementId } };
  }
  if (isolateMode.status === 'showing-isolate') {
    return { diagramMode, result: { kind: 'isolate', anchorId: isolateMode.elementId } };
  }
  if (findPathMode.status === 'showing-path') {
    return {
      diagramMode,
      result: { kind: 'path', sourceId: findPathMode.sourceId, targetId: findPathMode.targetId }
    };
  }
  return { diagramMode };
}

export function updateDiagramTransitionHistory(
  history: readonly DiagramTransitionSnapshot[],
  next: DiagramTransitionSnapshot
): DiagramTransitionHistoryUpdate {
  if (history.length === 0) return { history: [next] };
  const current = history[history.length - 1]!;
  if (sameDiagramTransitionSnapshot(current, next)) return { history };

  const previous = history[history.length - 2];
  if (previous !== undefined && sameDiagramTransitionSnapshot(previous, next)) {
    return {
      history: history.slice(0, -1),
      transition: transitionForResult(current.result, 'backward')
        ?? transitionForLevels(current.diagramMode, next.diagramMode)
    };
  }

  const transition = transitionForResult(next.result, 'forward')
    ?? transitionForResult(current.result, 'backward')
    ?? transitionForLevels(current.diagramMode, next.diagramMode);
  return { history: [...history, next], ...(transition === undefined ? {} : { transition }) };
}

export function sameDiagramTransitionSnapshot(
  left: DiagramTransitionSnapshot,
  right: DiagramTransitionSnapshot
): boolean {
  if (left.diagramMode !== right.diagramMode || left.result?.kind !== right.result?.kind) return false;
  if (left.result === undefined || right.result === undefined) return left.result === right.result;
  if (left.result.kind === 'path' && right.result.kind === 'path') {
    return left.result.sourceId === right.result.sourceId && left.result.targetId === right.result.targetId;
  }
  if (left.result.kind === 'path' || right.result.kind === 'path') return false;
  return left.result.anchorId === right.result.anchorId;
}

export function namespaceSvgIds(svg: string, namespace: string): string {
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') return svg;
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
  if (document.querySelector('parsererror') !== null || document.documentElement.nodeName !== 'svg') return svg;
  const ids = new Map<string, string>();
  for (const element of Array.from(document.querySelectorAll('[id]'))) {
    const id = element.getAttribute('id');
    if (id === null || id.length === 0) continue;
    const replacement = `${namespace}-${id}`;
    ids.set(id, replacement);
    element.setAttribute('id', replacement);
  }
  if (ids.size === 0) return new XMLSerializer().serializeToString(document.documentElement);

  for (const element of Array.from(document.querySelectorAll('*'))) {
    for (const attribute of Array.from(element.attributes)) {
      const rewritten = rewriteSvgReference(attribute.name.toLowerCase(), attribute.value, ids);
      if (rewritten !== attribute.value) element.setAttribute(attribute.name, rewritten);
    }
  }
  return new XMLSerializer().serializeToString(document.documentElement);
}

export function diagramModeTransition(from: DiagramMode, to: DiagramMode): DiagramTransition | undefined {
  const level = transitionForLevels(from, to);
  if (level !== undefined) return level;
  const fromDeployment = isDeploymentMode(from);
  const toDeployment = isDeploymentMode(to);
  if (fromDeployment === toDeployment) return undefined;
  return { kind: 'deployment', direction: toDeployment ? 'forward' : 'backward', anchorIds: [] };
}

export function diagramResultTransition(
  result: DiagramTransitionResult | undefined,
  direction: 'forward' | 'backward'
): DiagramTransition | undefined {
  return transitionForResult(result, direction);
}

function transitionForResult(
  result: DiagramTransitionResult | undefined,
  direction: 'forward' | 'backward'
): DiagramTransition | undefined {
  if (result === undefined) return undefined;
  if (result.kind === 'path') {
    return { kind: result.kind, direction, anchorIds: [result.sourceId, result.targetId] };
  }
  return { kind: result.kind, direction, anchorIds: [result.anchorId] };
}

function transitionForLevels(from: DiagramMode, to: DiagramMode): DiagramTransition | undefined {
  const fromLevel = logicalLevels[from];
  const toLevel = logicalLevels[to];
  if (fromLevel === undefined || toLevel === undefined || fromLevel === toLevel) return undefined;
  return { kind: 'level', direction: toLevel > fromLevel ? 'forward' : 'backward' };
}

function isDeploymentMode(mode: DiagramMode): boolean {
  return mode === 'deployment-system' || mode === 'deployment-container' || mode === 'deployment';
}

function rewriteSvgReference(name: string, value: string, ids: ReadonlyMap<string, string>): string {
  let rewritten = value.replace(/url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/g, (match, id: string) => {
    const replacement = ids.get(id);
    return replacement === undefined ? match : `url(#${replacement})`;
  });
  if ((name === 'href' || name === 'xlink:href') && rewritten.startsWith('#')) {
    const replacement = ids.get(rewritten.slice(1));
    if (replacement !== undefined) rewritten = `#${replacement}`;
  }
  return rewritten;
}
