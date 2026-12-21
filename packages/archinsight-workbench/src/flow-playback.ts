import { parseFlowStepClassToken, type FlowSequenceStep } from '@insight/language';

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
  readonly steps?: readonly FlowSequenceStep[];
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
  const participatingGroups = new Set(occurrences.map(({ group }) => group));
  participatingGroups.forEach((group) => group.classList.add('archinsight-flow-participant'));
  const labels = createPlaybackLabels(occurrences, options.steps ?? []);
  const dots = occurrences.map((occurrence) => ({ ...occurrence, token: createPlaybackToken(occurrence.group, occurrence.ordinal) }));
  const startedAt = now();
  let handle = 0;
  let disposed = false;

  const paint = (frame: FlowPlaybackFrame, showAll = false): void => {
    const activeGroups = new Set(
      dots.filter(({ ordinal }) => ordinal === frame.ordinal).map(({ group }) => group)
    );
    participatingGroups.forEach((group) => group.classList.toggle('archinsight-flow-step-active', activeGroups.has(group)));
    for (const occurrence of dots) {
      const active = frame.ordinal === occurrence.ordinal;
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
      occurrence.token.remove();
    }
    labels.forEach((label) => label.remove());
    participatingGroups.forEach((group) => group.classList.remove('archinsight-flow-participant', 'archinsight-flow-step-active'));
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
    const steps = Array.from(group.classList, parseFlowStepClassToken)
      .filter((candidate) => candidate?.flowId === flowId);
    const path = group.querySelector<SVGPathElement>('path:not(.archinsight-edge-hit-target)');
    if (steps.length === 0 || path === null || typeof path.getTotalLength !== 'function') continue;
    for (const step of steps) {
      occurrences.push({ group, path, ordinal: step!.ordinal, traversalDirection: step!.traversalDirection });
    }
  }
  return occurrences;
}

type FlowOccurrence = ReturnType<typeof flowOccurrences>[number];

interface PlaybackLabelRow {
  readonly kind: 'title' | 'source' | 'description';
  readonly value: string;
}

function createPlaybackLabels(
  occurrences: readonly FlowOccurrence[],
  steps: readonly FlowSequenceStep[],
): readonly SVGGElement[] {
  const stepByOrdinal = new Map(steps.map((step) => [step.ordinal, step]));
  const occurrencesByGroup = new Map<SVGGElement, FlowOccurrence[]>();
  for (const occurrence of occurrences) {
    const groupOccurrences = occurrencesByGroup.get(occurrence.group) ?? [];
    groupOccurrences.push(occurrence);
    occurrencesByGroup.set(occurrence.group, groupOccurrences);
  }
  const labels: SVGGElement[] = [];
  for (const [group, groupOccurrences] of occurrencesByGroup) {
    const anchor = playbackLabelAnchor(group, groupOccurrences[0]!.path);
    let bottom = anchor.y + 4;
    for (const occurrence of groupOccurrences.sort((left, right) => left.ordinal - right.ordinal)) {
      const step = stepByOrdinal.get(occurrence.ordinal);
      if (step === undefined) continue;
      const rows = playbackLabelRows(step);
      if (rows.length === 0) continue;
      const label = createPlaybackLabel(rows, anchor.x, bottom);
      group.append(label);
      labels.push(label);
      bottom -= playbackLabelHeight(rows) + 6;
    }
  }
  return labels;
}

function playbackLabelRows(step: FlowSequenceStep): readonly PlaybackLabelRow[] {
  const codeSymbol = step.codeSymbol ?? step.attributes.codeSymbol?.[0] ?? step.label;
  const codeSource = step.codeSource ?? step.attributes.codeSource?.[0];
  const description = step.description ?? step.attributes.description?.[0];
  return [
    ...(codeSymbol.trim().length === 0 ? [] : [{ kind: 'title' as const, value: codeSymbol }]),
    ...(codeSource === undefined ? [] : [{ kind: 'source' as const, value: `[ ${codeSource} ]` }]),
    ...(description === undefined ? [] : [{ kind: 'description' as const, value: description }]),
  ];
}

function playbackLabelAnchor(group: SVGGElement, path: SVGPathElement): { readonly x: number; readonly y: number } {
  const originalLabel = group.querySelector<SVGTextElement>('text:not(.archinsight-flow-token-label)');
  const x = Number(originalLabel?.getAttribute('x'));
  const y = Number(originalLabel?.getAttribute('y'));
  if (originalLabel !== null && Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  const point = path.getPointAtLength(path.getTotalLength() * .5);
  return { x: point.x, y: point.y };
}

function createPlaybackLabel(rows: readonly PlaybackLabelRow[], x: number, bottom: number): SVGGElement {
  const label = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  label.classList.add('archinsight-flow-step-label');
  label.setAttribute('aria-hidden', 'true');
  const displayedRows = rows.map((row) => ({ ...row, value: ellipsize(row.value, row.kind === 'description' ? 64 : 52) }));
  const width = Math.max(88, Math.min(360, Math.max(...displayedRows.map(({ value, kind }) =>
    [...value].length * (kind === 'title' ? 6.4 : 5.2)
  )) + 14));
  const height = playbackLabelHeight(displayedRows);
  label.setAttribute('transform', `translate(${x} ${bottom - height})`);
  const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  background.classList.add('archinsight-flow-step-label-background');
  background.setAttribute('x', String(-width / 2));
  background.setAttribute('y', '0');
  background.setAttribute('width', String(width));
  background.setAttribute('height', String(height));
  background.setAttribute('rx', '4');
  label.append(background);
  displayedRows.forEach((row, index) => {
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.classList.add('archinsight-flow-step-label-text', `archinsight-flow-step-label-${row.kind}`);
    text.setAttribute('x', '0');
    text.setAttribute('y', String(12 + index * 12));
    text.setAttribute('text-anchor', 'middle');
    text.textContent = row.value;
    label.append(text);
  });
  const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
  title.textContent = rows.map(({ value }) => value).join('\n');
  label.append(title);
  return label;
}

function playbackLabelHeight(rows: readonly PlaybackLabelRow[]): number {
  return rows.length * 12 + 6;
}

function ellipsize(value: string, maximum: number): string {
  return value.length <= maximum ? value : `${value.slice(0, maximum - 1)}…`;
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
