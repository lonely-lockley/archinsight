import { parseFlowStepClassToken } from '@insight/language';

export interface FlowPlaybackFrame {
  readonly ordinal: number;
  readonly progress: number;
}

export interface FlowPlaybackOptions {
  readonly stepDurationMs?: number;
  readonly stepGapMs?: number;
  readonly requestFrame?: (callback: FrameRequestCallback) => number;
  readonly cancelFrame?: (handle: number) => void;
  readonly now?: () => number;
  readonly playing?: boolean;
  readonly focusedOrdinal?: number;
  readonly reducedMotion?: boolean;
}

export function flowPlaybackFrame(
  ordinals: readonly number[],
  elapsedMs: number,
  stepDurationMs = 900,
  stepGapMs = 160,
): FlowPlaybackFrame | undefined {
  if (ordinals.length === 0) return undefined;
  const slot = Math.max(1, stepDurationMs) + Math.max(0, stepGapMs);
  const cycle = slot * ordinals.length;
  const position = ((elapsedMs % cycle) + cycle) % cycle;
  const index = Math.min(ordinals.length - 1, Math.floor(position / slot));
  return {
    ordinal: ordinals[index]!,
    progress: Math.min(1, (position - index * slot) / Math.max(1, stepDurationMs)),
  };
}

export function startFlowPlayback(
  host: Element,
  flowId: string,
  options: FlowPlaybackOptions = {},
): () => void {
  const requestFrame = options.requestFrame ?? requestAnimationFrame;
  const cancelFrame = options.cancelFrame ?? cancelAnimationFrame;
  const now = options.now ?? (() => performance.now());
  const occurrences = flowOccurrences(host, flowId);
  const ordinals = [...new Set(occurrences.map(({ ordinal }) => ordinal))].sort((left, right) => left - right);
  if (ordinals.length === 0) return () => {};
  const dots = occurrences.map((occurrence) => ({ ...occurrence, token: createPlaybackToken(occurrence.group, occurrence.ordinal) }));
  const startedAt = now();
  let handle = 0;
  let disposed = false;

  const paint = (frame: FlowPlaybackFrame, showAll = false): void => {
    for (const occurrence of dots) {
      const active = frame.ordinal === occurrence.ordinal;
      occurrence.group.classList.toggle('archinsight-flow-step-active', active);
      occurrence.token.setAttribute('visibility', showAll || active ? 'visible' : 'hidden');
      if (!showAll && !active) continue;
      const frameProgress = showAll ? .5 : frame.progress;
      const progress = occurrence.traversalDirection === 'reverse' ? 1 - frameProgress : frameProgress;
      const point = occurrence.path.getPointAtLength(occurrence.path.getTotalLength() * progress);
      occurrence.token.setAttribute('transform', `translate(${point.x} ${point.y})`);
    }
  };
  const render = (): void => {
    if (disposed) return;
    const frame = flowPlaybackFrame(ordinals, now() - startedAt, options.stepDurationMs, options.stepGapMs);
    if (frame !== undefined) paint(frame);
    handle = requestFrame(render);
  };
  const reducedMotion = options.reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const focusedOrdinal = ordinals.includes(options.focusedOrdinal ?? -1) ? options.focusedOrdinal! : ordinals[0]!;
  if (reducedMotion) {
    paint({ ordinal: focusedOrdinal, progress: .5 }, true);
  } else if (options.playing === false) {
    paint({ ordinal: focusedOrdinal, progress: .5 });
  } else {
    handle = requestFrame(render);
  }
  return () => {
    disposed = true;
    cancelFrame(handle);
    for (const occurrence of dots) {
      occurrence.group.classList.remove('archinsight-flow-step-active');
      occurrence.token.remove();
    }
  };
}

export function flowPlaybackOrdinals(host: Element, flowId: string): readonly number[] {
  const ordinals = Array.from(host.querySelectorAll<SVGGElement>('g.edge'))
    .flatMap((group) => Array.from(group.classList, parseFlowStepClassToken))
    .filter((step) => step?.flowId === flowId)
    .map((step) => step!.ordinal);
  return [...new Set(ordinals)].sort((left, right) => left - right);
}

function flowOccurrences(host: Element, flowId: string): readonly {
  readonly group: SVGGElement;
  readonly path: SVGPathElement;
  readonly ordinal: number;
  readonly traversalDirection: 'forward' | 'reverse';
}[] {
  const occurrences = [];
  for (const group of host.querySelectorAll<SVGGElement>('g.edge')) {
    const step = Array.from(group.classList, parseFlowStepClassToken).find((candidate) => candidate?.flowId === flowId);
    const path = group.querySelector<SVGPathElement>('path');
    if (step === undefined || path === null || typeof path.getTotalLength !== 'function') continue;
    occurrences.push({ group, path, ordinal: step.ordinal, traversalDirection: step.traversalDirection });
  }
  return occurrences;
}

function createPlaybackToken(group: SVGGElement, ordinal: number): SVGGElement {
  const token = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  token.classList.add('archinsight-flow-token');
  token.setAttribute('visibility', 'hidden');
  token.setAttribute('aria-hidden', 'true');
  const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  dot.classList.add('archinsight-flow-dot');
  dot.setAttribute('r', '8');
  const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  label.classList.add('archinsight-flow-token-label');
  label.setAttribute('text-anchor', 'middle');
  label.setAttribute('dominant-baseline', 'central');
  label.textContent = String(ordinal);
  token.append(dot, label);
  group.append(token);
  return token;
}
