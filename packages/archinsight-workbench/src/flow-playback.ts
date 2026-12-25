import { parseRenderIdentity, type FlowSequenceStep } from '@insight/language/diagram-viewer-runtime';
import { orderFlowPlayback, parseFlowRouteClassToken, parseFlowStepClassToken } from '@insight/language/flow-render-identity';

export interface FlowPlaybackFrame {
  readonly ordinal: number;
  readonly occurrenceIndex?: number;
  readonly playbackOrder?: number;
  readonly progress: number;
  readonly visible: boolean;
}

export interface FlowPlaybackTimelineStep {
  readonly ordinal: number;
  readonly occurrenceIndex?: number;
  readonly playbackOrder?: number;
  readonly travelDurationMs: number;
  readonly hiddenDurationMs: number;
}

export interface FlowPlaybackOptions {
  readonly speedUnitsPerSecond?: number;
  readonly requestFrame?: (callback: FrameRequestCallback) => number;
  readonly cancelFrame?: (handle: number) => void;
  readonly now?: () => number;
  readonly playing?: boolean;
  readonly focusedPlaybackOrder?: number;
  readonly reducedMotion?: boolean;
}

const DEFAULT_FLOW_PLAYBACK_SPEED_UNITS_PER_SECOND = 250;
const TARGET_EDGE_TRAVEL_DURATION_MS = 5_000;
const MAX_EDGE_SPEED_MULTIPLIER = 3;

export interface FlowPlaybackPathOccurrence {
  readonly group: SVGGElement;
  readonly path: SVGPathElement;
  readonly length: number;
  readonly ordinal: number;
  readonly occurrenceIndex: number;
  readonly traversalDirection: 'forward' | 'reverse';
  readonly playbackOrder?: number;
  readonly playbackContinuousFromPrevious?: boolean;
}

export interface FlowPlaybackPath {
  readonly host: Element;
  readonly occurrences: readonly FlowPlaybackPathOccurrence[];
  readonly steps: readonly FlowSequenceStep[];
}

export interface FlowPlaybackSnapshot {
  readonly status: 'playing' | 'paused';
}

export interface FlowPlaybackController {
  snapshot(): FlowPlaybackSnapshot;
  play(): FlowPlaybackSnapshot;
  pause(): FlowPlaybackSnapshot;
  toggle(): FlowPlaybackSnapshot;
  previous(): FlowPlaybackSnapshot;
  next(): FlowPlaybackSnapshot;
  close(): void;
}

export function flowPlaybackFrame(
  timeline: readonly FlowPlaybackTimelineStep[],
  elapsedMs: number,
): FlowPlaybackFrame | undefined {
  if (timeline.length === 0) return undefined;
  const cycle = timeline.reduce((sum, step) =>
    sum + Math.max(1, step.travelDurationMs) + Math.max(0, step.hiddenDurationMs), 0);
  let position = ((elapsedMs % cycle) + cycle) % cycle;
  for (const step of timeline) {
    const travelDurationMs = Math.max(1, step.travelDurationMs);
    if (position < travelDurationMs) {
      return {
        ordinal: step.ordinal,
        ...(step.occurrenceIndex === undefined ? {} : { occurrenceIndex: step.occurrenceIndex }),
        ...(step.playbackOrder === undefined ? {} : { playbackOrder: step.playbackOrder }),
        progress: position / travelDurationMs,
        visible: true,
      };
    }
    position -= travelDurationMs;
    const hiddenDurationMs = Math.max(0, step.hiddenDurationMs);
    if (position < hiddenDurationMs) {
      return {
        ordinal: step.ordinal,
        ...(step.occurrenceIndex === undefined ? {} : { occurrenceIndex: step.occurrenceIndex }),
        ...(step.playbackOrder === undefined ? {} : { playbackOrder: step.playbackOrder }),
        progress: 1,
        visible: false,
      };
    }
    position -= hiddenDurationMs;
  }
  const last = timeline[timeline.length - 1]!;
  return {
    ordinal: last.ordinal,
    ...(last.occurrenceIndex === undefined ? {} : { occurrenceIndex: last.occurrenceIndex }),
    ...(last.playbackOrder === undefined ? {} : { playbackOrder: last.playbackOrder }),
    progress: 1,
    visible: false,
  };
}

export function resolveFlowPlaybackPath(
  host: Element,
  flowId: string,
  steps: readonly FlowSequenceStep[] = [],
): FlowPlaybackPath {
  const compact = compactFlowOccurrences(host, steps);
  return { host, occurrences: compact.length > 0 ? compact : flowOccurrences(host, flowId), steps };
}

function compactFlowOccurrences(host: Element, steps: readonly FlowSequenceStep[]): readonly FlowPlaybackPathOccurrence[] {
  const stepsByRoute = new Map<string, number[]>();
  for (const { routeId, ordinal } of steps) {
    if (routeId === undefined) continue;
    const ordinals = stepsByRoute.get(routeId) ?? [];
    ordinals.push(ordinal);
    stepsByRoute.set(routeId, ordinals);
  }
  if (stepsByRoute.size === 0) return [];
  const occurrences = [...host.querySelectorAll<SVGGElement>('g.edge')].flatMap((group) => {
    const identity = parseRenderIdentity(group.id);
    const [, source, target] = identity?.provenance ?? [];
    if (identity?.kind !== 'edge' || source === undefined || target === undefined) return [];
    const routes = Array.from(group.classList, parseFlowRouteClassToken).flatMap((route) => {
      if (route === undefined) return [];
      return (stepsByRoute.get(route.routeId) ?? []).map((ordinal) => ({ ...route, ordinal }));
    });
    const path = group.querySelector<SVGPathElement>('path:not(.archinsight-edge-hit-target)');
    if (routes.length === 0 || path === null || typeof path.getTotalLength !== 'function') return [];
    const length = path.getTotalLength();
    return routes.map((route) => ({ ...route, source, target, group, path, length }));
  });
  return orderFlowPlayback(occurrences).map((occurrence, occurrenceIndex) => ({ ...occurrence, occurrenceIndex }));
}

export function createFlowPlaybackController(
  path: FlowPlaybackPath,
  options: FlowPlaybackOptions = {},
): FlowPlaybackController {
  const requestFrame = options.requestFrame ?? requestAnimationFrame;
  const cancelFrame = options.cancelFrame ?? cancelAnimationFrame;
  const now = options.now ?? (() => performance.now());
  const { host, steps } = path;
  const unitsPerMillisecond = Math.max(1, options.speedUnitsPerSecond ?? DEFAULT_FLOW_PLAYBACK_SPEED_UNITS_PER_SECOND) / 1_000;
  const occurrences = path.occurrences.map((occurrence) => ({
    ...occurrence,
    baseDurationMs: Math.max(1, Math.max(1, occurrence.length) / unitsPerMillisecond),
  }));
  const timeline = flowPlaybackTimeline(occurrences, unitsPerMillisecond);
  const phases = new Map(timeline.map((step) => [playbackPhaseKey(step), step]));
  const participatingGroups = new Set(occurrences.map(({ group }) => group));
  participatingGroups.forEach((group) => group.classList.add('archinsight-flow-participant'));
  const restoreEdgeLabels = hideParticipatingEdgeLabels(participatingGroups);
  const labelLayer = createPlaybackLabels(host, occurrences, steps);
  const dots = occurrences.map((occurrence) => {
    const phase = phases.get(playbackPhaseKey(occurrence))!;
    const edgeDuration = edgeTravelDuration(occurrence.baseDurationMs, phase.targetDurationMs);
    return {
      ...occurrence,
      progressScale: phase.travelDurationMs / edgeDuration,
      token: createPlaybackToken(occurrence.group, occurrence.ordinal),
    };
  });
  const reducedMotion = options.reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  let handle = 0;
  let disposed = false;
  let status: FlowPlaybackSnapshot['status'] = options.playing === false || reducedMotion || timeline.length === 0
    ? 'paused'
    : 'playing';
  let resumedAt = now();
  let elapsedBeforeResume = status === 'playing' && options.focusedPlaybackOrder === undefined
    ? 0
    : focusedTimelineElapsed(timeline, options.focusedPlaybackOrder);
  let currentFrame = flowPlaybackFrame(timeline, elapsedBeforeResume);

  const paint = (frame: FlowPlaybackFrame, showAll = false): void => {
    const activeGroups = new Set(
      dots.filter((occurrence) => frame.visible && isActiveOccurrence(occurrence, frame)).map(({ group }) => group)
    );
    participatingGroups.forEach((group) => group.classList.toggle('archinsight-flow-step-active', activeGroups.has(group)));
    for (const occurrence of dots) {
      const active = isActiveOccurrence(occurrence, frame);
      occurrence.token.setAttribute('visibility', showAll || (active && frame.visible) ? 'visible' : 'hidden');
      if (!showAll && (!active || !frame.visible)) continue;
      const edgeProgress = showAll ? .5 : Math.min(1, frame.progress * occurrence.progressScale);
      const progress = occurrence.traversalDirection === 'reverse' ? 1 - edgeProgress : edgeProgress;
      const point = occurrence.path.getPointAtLength(occurrence.length * progress);
      occurrence.token.setAttribute('transform', `translate(${point.x} ${point.y})`);
    }
  };
  const render = (): void => {
    if (disposed || status !== 'playing') return;
    handle = 0;
    const frame = flowPlaybackFrame(timeline, elapsedBeforeResume + now() - resumedAt);
    if (frame !== undefined) {
      currentFrame = frame;
      paint(frame);
    }
    handle = requestFrame(render);
  };
  const snapshot = (): FlowPlaybackSnapshot => ({ status });
  const cancelScheduledFrame = (): void => {
    if (handle === 0) return;
    cancelFrame(handle);
    handle = 0;
  };
  const pause = (): FlowPlaybackSnapshot => {
    if (disposed || status === 'paused') return snapshot();
    elapsedBeforeResume += now() - resumedAt;
    currentFrame = flowPlaybackFrame(timeline, elapsedBeforeResume) ?? currentFrame;
    status = 'paused';
    cancelScheduledFrame();
    if (currentFrame !== undefined) paint({ ...currentFrame, visible: true });
    return snapshot();
  };
  const play = (): FlowPlaybackSnapshot => {
    if (disposed || reducedMotion || timeline.length === 0 || status === 'playing') return snapshot();
    status = 'playing';
    resumedAt = now();
    handle = requestFrame(render);
    return snapshot();
  };
  const focusRelative = (offset: -1 | 1): FlowPlaybackSnapshot => {
    if (disposed || timeline.length === 0) return snapshot();
    if (status === 'playing') pause();
    const currentIndex = currentFrame === undefined ? 0 : timeline.findIndex((step) => playbackFrameMatchesStep(currentFrame!, step));
    const nextIndex = ((Math.max(0, currentIndex) + offset) % timeline.length + timeline.length) % timeline.length;
    elapsedBeforeResume = timelineElapsedAt(timeline, nextIndex, .5);
    currentFrame = flowPlaybackFrame(timeline, elapsedBeforeResume);
    if (currentFrame !== undefined) paint({ ...currentFrame, visible: true });
    return snapshot();
  };
  const close = (): void => {
    if (disposed) return;
    disposed = true;
    cancelScheduledFrame();
    for (const occurrence of dots) {
      occurrence.token.remove();
    }
    labelLayer?.remove();
    restoreEdgeLabels();
    participatingGroups.forEach((group) => group.classList.remove('archinsight-flow-participant', 'archinsight-flow-step-active'));
  };

  if (currentFrame !== undefined && status === 'paused') paint({ ...currentFrame, progress: .5, visible: true }, reducedMotion);
  else if (status === 'playing') handle = requestFrame(render);

  return {
    snapshot,
    play,
    pause,
    toggle: () => status === 'playing' ? pause() : play(),
    previous: () => focusRelative(-1),
    next: () => focusRelative(1),
    close,
  };
}

export function flowPlaybackOrdinals(host: Element, flowId: string): readonly number[] {
  const ordinals = Array.from(host.querySelectorAll<SVGGElement>('g.edge'))
    .flatMap((group) => Array.from(group.classList, parseFlowStepClassToken))
    .filter((step) => step?.flowId === flowId)
    .map((step) => step!.ordinal);
  return [...new Set(ordinals)].sort((left, right) => left - right);
}

export function flowPlaybackOrders(host: Element, flowId: string): readonly number[] {
  const orders = Array.from(host.querySelectorAll<SVGGElement>('g.edge'))
    .flatMap((group) => Array.from(group.classList, parseFlowStepClassToken))
    .filter((step) => step?.flowId === flowId)
    .map((step) => step!.playbackOrder ?? step!.ordinal);
  return [...new Set(orders)].sort((left, right) => left - right);
}

function flowOccurrences(host: Element, flowId: string): readonly FlowPlaybackPathOccurrence[] {
  const occurrences = [];
  for (const group of host.querySelectorAll<SVGGElement>('g.edge')) {
    const steps = Array.from(group.classList, parseFlowStepClassToken)
      .filter((candidate) => candidate?.flowId === flowId);
    const path = group.querySelector<SVGPathElement>('path:not(.archinsight-edge-hit-target)');
    if (steps.length === 0 || path === null || typeof path.getTotalLength !== 'function') continue;
    const length = path.getTotalLength();
    for (const step of steps) {
      occurrences.push({
        group,
        path,
        length,
        ordinal: step!.ordinal,
        occurrenceIndex: occurrences.length,
        traversalDirection: step!.traversalDirection,
        ...(step!.playbackOrder === undefined ? {} : { playbackOrder: step!.playbackOrder }),
        ...(step!.playbackContinuousFromPrevious === undefined
          ? {}
          : { playbackContinuousFromPrevious: step!.playbackContinuousFromPrevious }),
      });
    }
  }
  return occurrences;
}

type FlowOccurrence = FlowPlaybackPathOccurrence;

function isActiveOccurrence(occurrence: FlowOccurrence, frame: FlowPlaybackFrame): boolean {
  return frame.ordinal === occurrence.ordinal
    && (frame.playbackOrder === undefined || frame.playbackOrder === occurrence.playbackOrder)
    && (frame.playbackOrder !== undefined
      || frame.occurrenceIndex === undefined
      || frame.occurrenceIndex === occurrence.occurrenceIndex);
}

function playbackPhaseKey({ playbackOrder, occurrenceIndex }: Pick<FlowPlaybackTimelineStep, 'playbackOrder' | 'occurrenceIndex'>): string {
  return playbackOrder === undefined ? `occurrence:${occurrenceIndex}` : `playback:${playbackOrder}`;
}

type TimedFlowOccurrence = FlowOccurrence & { readonly baseDurationMs: number };
type FlowPlaybackPhase = FlowPlaybackTimelineStep & { readonly targetDurationMs: number };

function edgeTravelDuration(baseDurationMs: number, targetDurationMs: number): number {
  return Math.max(targetDurationMs, baseDurationMs / MAX_EDGE_SPEED_MULTIPLIER);
}

function flowPlaybackTimeline(
  occurrences: readonly TimedFlowOccurrence[],
  unitsPerMillisecond: number,
): readonly FlowPlaybackPhase[] {
  const grouped = new Map<string, TimedFlowOccurrence[]>();
  for (const occurrence of occurrences) {
    const key = playbackPhaseKey(occurrence);
    const values = grouped.get(key) ?? [];
    values.push(occurrence);
    grouped.set(key, values);
  }
  const segments = [...grouped.values()].map((group) => {
    const targetDurationMs = group.reduce((shortest, { baseDurationMs }) => Math.min(shortest, baseDurationMs),
      TARGET_EDGE_TRAVEL_DURATION_MS);
    const travelDurationMs = group.reduce((longest, { baseDurationMs }) =>
      Math.max(longest, edgeTravelDuration(baseDurationMs, targetDurationMs)), targetDurationMs);
    return {
      ordinal: group[0]!.ordinal,
      occurrences: group,
      playbackOrder: group[0]!.playbackOrder,
      occurrenceIndex: group[0]!.playbackOrder === undefined ? group[0]!.occurrenceIndex : undefined,
      targetDurationMs,
      travelDurationMs,
    };
  }).sort((left, right) => {
    if (left.playbackOrder !== undefined && right.playbackOrder !== undefined) {
      return left.playbackOrder - right.playbackOrder;
    }
    return left.ordinal - right.ordinal
      || (left.occurrenceIndex ?? 0) - (right.occurrenceIndex ?? 0);
  });
  return segments.map(({ ordinal, occurrences: current, targetDurationMs, travelDurationMs, playbackOrder, occurrenceIndex }, index) => {
    const next = segments[(index + 1) % segments.length]!;
    const explicitlyContinuous = next.occurrences.filter(({ playbackContinuousFromPrevious }) =>
      playbackContinuousFromPrevious === true
    );
    const legacyContinuous = next.occurrences.every(({ playbackContinuousFromPrevious }) =>
      playbackContinuousFromPrevious === undefined
    ) && next.ordinal === ordinal + 1;
    return {
      ordinal,
      ...(playbackOrder === undefined ? {} : { playbackOrder }),
      ...(occurrenceIndex === undefined ? {} : { occurrenceIndex }),
      targetDurationMs,
      travelDurationMs,
      hiddenDurationMs: (explicitlyContinuous.length > 0 || legacyContinuous)
        ? playbackTransitionDistance(current, explicitlyContinuous.length > 0 ? explicitlyContinuous : next.occurrences)
          / unitsPerMillisecond
        : 0,
    };
  });
}

function playbackStepOrder(step: FlowPlaybackTimelineStep): number {
  return step.playbackOrder ?? step.ordinal;
}

function focusedTimelineElapsed(
  timeline: readonly FlowPlaybackTimelineStep[],
  focusedPlaybackOrder: number | undefined,
): number {
  if (timeline.length === 0) return 0;
  const index = focusedPlaybackOrder === undefined
    ? 0
    : Math.max(0, timeline.findIndex((step) => playbackStepOrder(step) === focusedPlaybackOrder));
  return timelineElapsedAt(timeline, index, .5);
}

function timelineElapsedAt(
  timeline: readonly FlowPlaybackTimelineStep[],
  index: number,
  progress: number,
): number {
  return timeline.slice(0, index).reduce((elapsed, step) =>
    elapsed + Math.max(1, step.travelDurationMs) + Math.max(0, step.hiddenDurationMs), 0)
    + Math.max(1, timeline[index]?.travelDurationMs ?? 1) * progress;
}

function playbackFrameMatchesStep(frame: FlowPlaybackFrame, step: FlowPlaybackTimelineStep): boolean {
  if (frame.playbackOrder !== undefined || step.playbackOrder !== undefined) {
    return frame.playbackOrder === step.playbackOrder;
  }
  return frame.ordinal === step.ordinal && frame.occurrenceIndex === step.occurrenceIndex;
}

function playbackTransitionDistance(
  current: readonly FlowOccurrence[],
  next: readonly FlowOccurrence[],
): number {
  let shortest = Number.POSITIVE_INFINITY;
  for (const from of current) {
    const fromPoint = playbackOccurrencePoint(from, 'end');
    for (const to of next) {
      const toPoint = playbackOccurrencePoint(to, 'start');
      shortest = Math.min(shortest, Math.hypot(toPoint.x - fromPoint.x, toPoint.y - fromPoint.y));
    }
  }
  return Number.isFinite(shortest) ? shortest : 0;
}

function playbackOccurrencePoint(
  occurrence: FlowOccurrence,
  endpoint: 'start' | 'end',
): DOMPoint {
  const forwardDistance = endpoint === 'start' ? 0 : occurrence.length;
  const distance = occurrence.traversalDirection === 'forward'
    ? forwardDistance
    : occurrence.length - forwardDistance;
  return occurrence.path.getPointAtLength(distance);
}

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
  for (const occurrence of firstPlaybackOccurrences(occurrences)) {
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
    const placement = playbackLabelPlacement(groupOccurrences[0]!, spec.width, spec.height, occupied, viewport);
    layer ??= createPlaybackLabelLayer(group);
    layer.append(createPlaybackLabel(spec, placement.x + spec.width / 2, placement.y));
    occupied.push(placement);
  }
  return layer;
}

function firstPlaybackOccurrences(occurrences: readonly FlowOccurrence[]): readonly FlowOccurrence[] {
  const firstByOrdinal = new Map<number, FlowOccurrence>();
  for (const occurrence of occurrences) {
    const current = firstByOrdinal.get(occurrence.ordinal);
    if (current === undefined || playbackOccurrenceComesBefore(occurrence, current)) {
      firstByOrdinal.set(occurrence.ordinal, occurrence);
    }
  }
  return [...firstByOrdinal.values()].sort((left, right) => left.occurrenceIndex - right.occurrenceIndex);
}

function playbackOccurrenceComesBefore(left: FlowOccurrence, right: FlowOccurrence): boolean {
  if (left.playbackOrder !== undefined || right.playbackOrder !== undefined) {
    const leftOrder = left.playbackOrder ?? Number.POSITIVE_INFINITY;
    const rightOrder = right.playbackOrder ?? Number.POSITIVE_INFINITY;
    if (leftOrder !== rightOrder) return leftOrder < rightOrder;
  }
  return left.occurrenceIndex < right.occurrenceIndex;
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
  const background = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
  background.classList.add('archinsight-flow-step-label-background');
  background.setAttribute('x', String(-spec.width / 2));
  background.setAttribute('y', '0');
  background.setAttribute('width', String(spec.width));
  background.setAttribute('height', String(spec.height));
  const glass = document.createElement('div');
  glass.classList.add('archinsight-flow-step-label-glass');
  background.append(glass);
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
  occurrence: FlowOccurrence,
  width: number,
  height: number,
  occupied: readonly PlaybackRect[],
  viewport: PlaybackRect | undefined,
): PlaybackRect {
  const { path, length: totalLength } = occurrence;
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
