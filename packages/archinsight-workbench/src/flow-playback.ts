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
  const restoreEdgeLabels = hideParticipatingEdgeLabels(participatingGroups);
  const labelLayer = createPlaybackLabels(host, occurrences, options.steps ?? []);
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
    labelLayer?.remove();
    restoreEdgeLabels();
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

interface PlaybackRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface PlaybackLabelSpec {
  readonly rows: readonly PlaybackLabelRow[];
  readonly width: number;
  readonly height: number;
}

function createPlaybackLabels(
  host: Element,
  occurrences: readonly FlowOccurrence[],
  steps: readonly FlowSequenceStep[],
): SVGGElement | undefined {
  const stepByOrdinal = new Map(steps.map((step) => [step.ordinal, step]));
  const occurrencesByGroup = new Map<SVGGElement, FlowOccurrence[]>();
  for (const occurrence of occurrences) {
    const groupOccurrences = occurrencesByGroup.get(occurrence.group) ?? [];
    groupOccurrences.push(occurrence);
    occurrencesByGroup.set(occurrence.group, groupOccurrences);
  }
  const occupied = playbackLabelObstacles(host);
  const viewport = playbackLabelViewport(occurrences);
  let layer: SVGGElement | undefined;
  for (const [group, groupOccurrences] of occurrencesByGroup) {
    const rows = groupOccurrences
      .sort((left, right) => left.ordinal - right.ordinal)
      .flatMap((occurrence): readonly PlaybackLabelRow[] => {
        const step = stepByOrdinal.get(occurrence.ordinal);
        if (step === undefined) return [];
        return playbackLabelRows(step);
      });
    if (rows.length === 0) continue;
    const spec = playbackLabelSpec(rows);
    const placement = playbackLabelPlacement(groupOccurrences[0]!.path, spec.width, spec.height, occupied, viewport);
    layer ??= createPlaybackLabelLayer(group);
    layer.append(createPlaybackLabel(spec, placement.x + spec.width / 2, placement.y));
    occupied.push(placement);
  }
  return layer;
}

function createPlaybackLabelLayer(group: SVGGElement): SVGGElement {
  const layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  layer.classList.add('archinsight-flow-playback-overlay');
  layer.setAttribute('aria-hidden', 'true');
  const graph = group.closest<SVGGElement>('g.graph');
  (graph ?? group.ownerSVGElement ?? group.parentElement ?? group).append(layer);
  return layer;
}

function hideParticipatingEdgeLabels(groups: ReadonlySet<SVGGElement>): () => void {
  const hidden = Array.from(groups)
    .flatMap((group) => Array.from(group.querySelectorAll<SVGTextElement>('text')))
    .map((element) => ({ element, visibility: element.getAttribute('visibility') }));
  hidden.forEach(({ element }) => element.setAttribute('visibility', 'hidden'));
  return () => hidden.forEach(({ element, visibility }) => {
    if (visibility === null) element.removeAttribute('visibility');
    else element.setAttribute('visibility', visibility);
  });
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

function playbackLabelSpec(rows: readonly PlaybackLabelRow[]): PlaybackLabelSpec {
  const displayedRows = rows.map((row) => ({ ...row, value: ellipsize(row.value, row.kind === 'description' ? 64 : 52) }));
  return {
    rows: displayedRows,
    width: Math.max(88, Math.min(360, Math.max(...displayedRows.map(({ value, kind }) =>
      [...value].length * (kind === 'title' ? 6.4 : 5.2)
    )) + 14)),
    height: playbackLabelHeight(displayedRows),
  };
}

function createPlaybackLabel(spec: PlaybackLabelSpec, x: number, top: number): SVGGElement {
  const label = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  label.classList.add('archinsight-flow-step-label');
  label.setAttribute('aria-hidden', 'true');
  label.setAttribute('transform', `translate(${x} ${top})`);
  const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  background.classList.add('archinsight-flow-step-label-background');
  background.setAttribute('x', String(-spec.width / 2));
  background.setAttribute('y', '0');
  background.setAttribute('width', String(spec.width));
  background.setAttribute('height', String(spec.height));
  background.setAttribute('rx', '4');
  label.append(background);
  spec.rows.forEach((row, index) => {
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.classList.add('archinsight-flow-step-label-text', `archinsight-flow-step-label-${row.kind}`);
    text.setAttribute('x', '0');
    text.setAttribute('y', String(12 + index * 12));
    text.setAttribute('text-anchor', 'middle');
    text.textContent = row.value;
    label.append(text);
  });
  const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
  title.textContent = spec.rows.map(({ value }) => value).join('\n');
  label.append(title);
  return label;
}

function playbackLabelObstacles(host: Element): PlaybackRect[] {
  return Array.from(host.querySelectorAll<SVGGraphicsElement>('g.node, g.edge text, g.cluster text'))
    .flatMap((element): readonly PlaybackRect[] => {
      if (element.closest('g.edge')?.classList.contains('archinsight-flow-participant') === true) return [];
      try {
        if (typeof element.getBBox !== 'function') return [];
        const box = element.getBBox();
        if (![box.x, box.y, box.width, box.height].every(Number.isFinite)) return [];
        return [inflatePlaybackRect(box, 6)];
      } catch {
        return [];
      }
    });
}

function playbackLabelViewport(occurrences: readonly FlowOccurrence[]): PlaybackRect | undefined {
  const graph = occurrences[0]?.group.closest<SVGGElement>('g.graph');
  if (graph === null || graph === undefined || typeof graph.getBBox !== 'function') return undefined;
  try {
    const box = graph.getBBox();
    if (![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) return undefined;
    return insetPlaybackRect(box, Math.min(6, box.width / 4, box.height / 4));
  } catch {
    return undefined;
  }
}

function playbackLabelPlacement(
  path: SVGPathElement,
  width: number,
  height: number,
  occupied: readonly PlaybackRect[],
  viewport: PlaybackRect | undefined,
): PlaybackRect {
  const totalLength = path.getTotalLength();
  const candidates: PlaybackRect[] = [];
  for (const fraction of [.5, .35, .65, .2, .8]) {
    const distance = totalLength * fraction;
    const point = path.getPointAtLength(distance);
    const before = path.getPointAtLength(Math.max(0, distance - Math.max(1, totalLength * .015)));
    const after = path.getPointAtLength(Math.min(totalLength, distance + Math.max(1, totalLength * .015)));
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    const magnitude = Math.hypot(dx, dy) || 1;
    const normal = { x: -dy / magnitude, y: dx / magnitude };
    for (const clearance of [12, 28, 48]) {
      for (const side of [-1, 1]) {
        const centerX = point.x + normal.x * side * (height / 2 + clearance);
        const centerY = point.y + normal.y * side * (height / 2 + clearance);
        const candidate = { x: centerX - width / 2, y: centerY - height / 2, width, height };
        candidates.push(viewport === undefined ? candidate : clampPlaybackRect(candidate, viewport));
      }
    }
  }
  return candidates.reduce((best, candidate) =>
    playbackPlacementScore(candidate, occupied) < playbackPlacementScore(best, occupied) ? candidate : best
  );
}

function clampPlaybackRect(rect: PlaybackRect, bounds: PlaybackRect): PlaybackRect {
  const x = rect.width >= bounds.width
    ? bounds.x
    : Math.min(Math.max(rect.x, bounds.x), bounds.x + bounds.width - rect.width);
  const y = rect.height >= bounds.height
    ? bounds.y
    : Math.min(Math.max(rect.y, bounds.y), bounds.y + bounds.height - rect.height);
  return { ...rect, x, y };
}

function playbackPlacementScore(candidate: PlaybackRect, occupied: readonly PlaybackRect[]): number {
  return occupied.reduce((score, obstacle) => score + playbackRectOverlap(candidate, obstacle), 0);
}

function playbackRectOverlap(left: PlaybackRect, right: PlaybackRect): number {
  const width = Math.max(0, Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x));
  const height = Math.max(0, Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y));
  return width * height;
}

function inflatePlaybackRect(rect: PlaybackRect, padding: number): PlaybackRect {
  return {
    x: rect.x - padding,
    y: rect.y - padding,
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
  };
}

function insetPlaybackRect(rect: PlaybackRect, padding: number): PlaybackRect {
  return {
    x: rect.x + padding,
    y: rect.y + padding,
    width: Math.max(0, rect.width - padding * 2),
    height: Math.max(0, rect.height - padding * 2),
  };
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
