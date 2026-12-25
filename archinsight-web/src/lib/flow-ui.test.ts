// @vitest-environment happy-dom

import { flowClassToken, flowStepClassToken, renderIdentity, type FlowSequenceDiagram, type FlowSequenceStep } from '@insight/language';
import { flowIdsForEdge, flowRouteClassToken } from '@insight/language/flow-render-identity';
import { filterFlowDiagrams, selectFlowDiagrams } from '@archinsight/workbench/flow-picker-model';
import {
  createFlowPlaybackController,
  flowPlaybackFrame,
  flowPlaybackOrders,
  flowPlaybackOrdinals,
  resolveFlowPlaybackPath,
  type FlowPlaybackOptions,
} from '@archinsight/workbench/flow-playback';
import { idleFlowPlayback, updateFlowPlayback } from '@archinsight/workbench/flow-playback-model';
import { describe, expect, it, vi } from 'vitest';

const flows: readonly FlowSequenceDiagram[] = [
  diagram('checkout', 'Checkout', 'Customer payment'),
  diagram('refund', 'Refund', 'Return money')
];

describe('flow UI model', () => {
  it('searches by flow identity, title, description, and source', () => {
    expect(filterFlowDiagrams(flows, 'payment').map(({ id }) => id)).toEqual(['checkout']);
    expect(filterFlowDiagrams(flows, 'refund.ai').map(({ id }) => id)).toEqual(['refund']);
    expect(filterFlowDiagrams(flows, '')).toBe(flows);
    expect(selectFlowDiagrams(flows, ['refund']).map(({ id }) => id)).toEqual(['refund']);
  });

  it('advances through visible paths and invisible geometry-based transitions', () => {
    const timeline = [
      { ordinal: 2, travelDurationMs: 100, hiddenDurationMs: 20 },
      { ordinal: 5, travelDurationMs: 100, hiddenDurationMs: 40 },
    ];
    expect(flowPlaybackFrame(timeline, 0)).toEqual({ ordinal: 2, progress: 0, visible: true });
    expect(flowPlaybackFrame(timeline, 50)).toEqual({ ordinal: 2, progress: .5, visible: true });
    expect(flowPlaybackFrame(timeline, 110)).toEqual({ ordinal: 2, progress: 1, visible: false });
    expect(flowPlaybackFrame(timeline, 170)).toEqual({ ordinal: 5, progress: .5, visible: true });
    expect(flowPlaybackFrame([], 20)).toBeUndefined();
  });

  it('derives playback steps only from edges rendered in the current diagram', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 4, 'forward')}"><path /></g>
      <g class="edge ${flowStepClassToken('refund', 2, 'forward')}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'reverse')}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 4, 'forward')}"><path /></g>
    </svg>`;

    expect(flowPlaybackOrdinals(host, 'checkout')).toEqual([1, 4]);
    expect(flowPlaybackOrdinals(host, 'refund')).toEqual([2]);
  });

  it('derives manual playback phases from indexed physical order', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 2, true)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 1, false)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 2, true)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 4, 'forward', 3, false)}"><path /></g>
    </svg>`;

    expect(flowPlaybackOrders(host, 'checkout')).toEqual([1, 2, 3]);
  });

  it('resolves a compact route only for the selected flow and reuses it across steps', () => {
    const routeId = `route-${'a'.repeat(32)}`;
    const step = { ...flowStep(1, undefined, undefined, undefined), routeId };
    const host = document.createElement('div');
    const edge = (source: string, target: string, hop: number) => {
      const token = flowRouteClassToken({
        routeId, traversalDirection: 'reverse', environment: 'eu', physicalOrder: hop,
        physicalContinuousFromPrevious: hop === 2,
      }, hop);
      return `<g id="${renderIdentity('edge', [`edge-${hop}`, source, target])}" class="edge ${token}"><path /></g>`;
    };
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">${edge('api', 'gateway', 2)}${edge('gateway', 'worker', 1)}</svg>`;
    host.querySelectorAll<SVGPathElement>('path').forEach((path) => { path.getTotalLength = () => 10; });
    expect(flowIdsForEdge(host.querySelector('g')!.classList, [
      { ...flows[0]!, steps: [step] },
      { ...flows[1]!, steps: [flowStep(1, undefined, undefined, undefined)] },
    ])).toEqual(['checkout']);
    const path = resolveFlowPlaybackPath(host, 'checkout', [step, { ...step, ordinal: 3 }]);
    expect(path.occurrences.map(({ ordinal, playbackOrder, traversalDirection, playbackContinuousFromPrevious }) =>
      [ordinal, playbackOrder, traversalDirection, playbackContinuousFromPrevious])).toEqual([
      [1, 1, 'reverse', false], [1, 2, 'reverse', true],
      [3, 3, 'reverse', false], [3, 4, 'reverse', true],
    ]);
  });

  it('keeps flow selection and toolbar status in a pure state machine', () => {
    const playing = updateFlowPlayback(idleFlowPlayback, { type: 'select', flowId: 'checkout' });
    const paused = updateFlowPlayback(playing, { type: 'status', status: 'paused' });
    expect(paused).toMatchObject({ flowId: 'checkout', status: 'paused' });
    expect(updateFlowPlayback(paused, { type: 'status', status: 'playing' }).status).toBe('playing');
    expect(updateFlowPlayback(paused, { type: 'close' }).status).toBe('idle');
  });

  it('animates the matching SVG edge and cleans up its dot', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg"><g class="edge ${flowClassToken('checkout')} ${flowStepClassToken('checkout', 1, 'forward')}"><path d="M0 0 L100 0" /><text>Static edge label</text></g></svg>`;
    const path = host.querySelector('path') as SVGPathElement;
    const getTotalLength = vi.fn(() => 100);
    path.getTotalLength = getTotalLength;
    path.getPointAtLength = (length) => ({ x: length, y: 7 } as DOMPoint);
    let callback: FrameRequestCallback | undefined;
    let time = 0;
    const cancelFrame = vi.fn();
    const dispose = startFlowPlayback(host, 'checkout', {
      speedUnitsPerSecond: 1_000,
      now: () => time,
      requestFrame: (next) => { callback = next; return 42; },
      cancelFrame,
      steps: [flowStep(1, 'submitOrder', 'src/CheckoutController.ts', 'Submits checkout')]
    });

    time = 50;
    callback?.(time);
    const token = host.querySelector('.archinsight-flow-token');
    expect(token?.getAttribute('transform')).toBe('translate(50 7)');
    expect(token?.getAttribute('visibility')).toBe('visible');
    expect(token?.textContent).toBe('1');
    expect(host.querySelector('g.edge')?.classList.contains('archinsight-flow-participant')).toBe(true);
    const flowLabel = host.querySelector('.archinsight-flow-step-label');
    expect(flowLabel?.textContent).toContain('submitOrder');
    expect(flowLabel?.textContent).toContain('[ src/CheckoutController.ts ]');
    expect(flowLabel?.textContent).toContain('Submits checkout');
    expect(flowLabel?.querySelector('.archinsight-flow-step-label-background')?.localName).toBe('foreignObject');
    expect(flowLabel?.querySelector('.archinsight-flow-step-label-glass')).not.toBeNull();
    expect(host.querySelector('g.edge > text')?.getAttribute('visibility')).toBe('hidden');
    expect(getTotalLength).toHaveBeenCalledOnce();

    dispose.close();
    expect(host.querySelector('circle')).toBeNull();
    expect(host.querySelector('.archinsight-flow-step-label')).toBeNull();
    expect(host.querySelector('g.edge > text')?.hasAttribute('visibility')).toBe(false);
    expect(host.querySelector('g.edge')?.classList.contains('archinsight-flow-participant')).toBe(false);
    expect(cancelFrame).toHaveBeenCalledWith(42);
  });

  it('plays deployment realizations of one logical step one after another', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward')}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward')}"><path /></g>
    </svg>`;
    const paths = Array.from(host.querySelectorAll<SVGPathElement>('path'));
    paths.forEach((path, index) => {
      const startX = index * 140;
      path.getTotalLength = () => 100;
      path.getPointAtLength = (length) => ({ x: startX + length, y: 10 } as DOMPoint);
    });
    let callback: FrameRequestCallback | undefined;
    let time = 0;
    const dispose = startFlowPlayback(host, 'checkout', {
      speedUnitsPerSecond: 1_000,
      now: () => time,
      requestFrame: (next) => { callback = next; return 1; },
      cancelFrame: vi.fn(),
    });
    const tokens = () => Array.from(host.querySelectorAll<SVGGElement>('.archinsight-flow-token'));
    const visibleTokens = () => tokens().filter((token) => token.getAttribute('visibility') === 'visible');

    time = 50;
    callback?.(time);
    expect(visibleTokens()).toHaveLength(1);
    expect(visibleTokens()[0]?.getAttribute('transform')).toBe('translate(50 10)');

    time = 100;
    callback?.(time);
    expect(visibleTokens()).toHaveLength(1);
    expect(visibleTokens()[0]?.getAttribute('transform')).toBe('translate(140 10)');
    expect(host.querySelectorAll('.archinsight-flow-step-active')).toHaveLength(1);
    dispose.close();
  });

  it('does not simulate travel across flow steps omitted from the current diagram', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward')}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 4, 'forward')}"><path /></g>
    </svg>`;
    const [first, fourth] = Array.from(host.querySelectorAll<SVGPathElement>('path'));
    first!.getTotalLength = () => 100;
    first!.getPointAtLength = (length) => ({ x: length, y: 10 } as DOMPoint);
    fourth!.getTotalLength = () => 100;
    fourth!.getPointAtLength = (length) => ({ x: 1000 + length, y: 10 } as DOMPoint);
    let callback: FrameRequestCallback | undefined;
    let time = 0;
    const dispose = startFlowPlayback(host, 'checkout', {
      speedUnitsPerSecond: 1_000,
      now: () => time,
      requestFrame: (next) => { callback = next; return 1; },
      cancelFrame: vi.fn(),
    });

    time = 100;
    callback?.(time);
    const visible = Array.from(host.querySelectorAll<SVGGElement>('.archinsight-flow-token'))
      .filter((token) => token.getAttribute('visibility') === 'visible');
    expect(visible).toHaveLength(1);
    expect(visible[0]?.textContent).toBe('4');
    expect(visible[0]?.getAttribute('transform')).toBe('translate(1000 10)');
    dispose.close();
  });

  it('uses indexed physical order, direction, and continuity for deployment playback', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 1, 'reverse', 2, true)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'reverse', 1, false)}"><path /></g>
    </svg>`;
    const [second, first] = Array.from(host.querySelectorAll<SVGPathElement>('path'));
    second!.getTotalLength = () => 100;
    second!.getPointAtLength = (length) => ({ x: length, y: 10 } as DOMPoint);
    first!.getTotalLength = () => 100;
    first!.getPointAtLength = (length) => ({ x: 140 + length, y: 10 } as DOMPoint);
    let callback: FrameRequestCallback | undefined;
    let time = 0;
    const dispose = startFlowPlayback(host, 'checkout', {
      speedUnitsPerSecond: 1_000,
      now: () => time,
      requestFrame: (next) => { callback = next; return 1; },
      cancelFrame: vi.fn(),
      steps: [flowStep(1, 'checkout', 'src/CheckoutController.ts', 'Submits checkout')],
    });
    const visibleTransform = () => Array.from(host.querySelectorAll<SVGGElement>('.archinsight-flow-token'))
      .find((token) => token.getAttribute('visibility') === 'visible')?.getAttribute('transform');

    callback?.(time);
    expect(visibleTransform()).toBe('translate(240 10)');
    const labels = host.querySelectorAll<SVGGElement>('.archinsight-flow-step-label');
    expect(labels).toHaveLength(1);
    expect(labels[0]?.getAttribute('transform')).toMatch(/^translate\(190 /);

    time = 139;
    callback?.(time);
    expect(visibleTransform()).toBeUndefined();
    expect(dispose.pause().status).toBe('paused');
    expect(visibleTransform()).toBe('translate(140 10)');
    expect(dispose.play().status).toBe('playing');

    time = 140;
    callback?.(time);
    expect(visibleTransform()).toBe('translate(100 10)');
    dispose.close();
  });

  it('plays the same indexed route phase in different environments concurrently', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 2, true)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 1, false)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 2, true)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 1, false)}"><path /></g>
    </svg>`;
    const starts = [100, 0, 300, 200];
    Array.from(host.querySelectorAll<SVGPathElement>('path')).forEach((path, index) => {
      path.getTotalLength = () => 100;
      path.getPointAtLength = (length) => ({ x: starts[index]! + length, y: 10 } as DOMPoint);
    });
    let callback: FrameRequestCallback | undefined;
    let time = 0;
    const dispose = startFlowPlayback(host, 'checkout', {
      speedUnitsPerSecond: 1_000,
      now: () => time,
      requestFrame: (next) => { callback = next; return 1; },
      cancelFrame: vi.fn(),
    });
    const visibleTransforms = () => Array.from(host.querySelectorAll<SVGGElement>('.archinsight-flow-token'))
      .filter((token) => token.getAttribute('visibility') === 'visible')
      .map((token) => token.getAttribute('transform'));

    callback?.(time);
    expect(visibleTransforms()).toEqual(['translate(0 10)', 'translate(200 10)']);

    time = 100;
    callback?.(time);
    expect(visibleTransforms()).toEqual(['translate(100 10)', 'translate(300 10)']);
    dispose.close();
  });

  it('pauses and steps on one indexed physical phase instead of the whole logical ordinal', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 1, false)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 2, true)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 2, true)}"><path /></g>
    </svg>`;
    const starts = [0, 140, 280];
    Array.from(host.querySelectorAll<SVGPathElement>('path')).forEach((path, index) => {
      path.getTotalLength = () => 100;
      path.getPointAtLength = (length) => ({ x: starts[index]! + length, y: 10 } as DOMPoint);
    });

    const dispose = startFlowPlayback(host, 'checkout', {
      playing: false,
      focusedPlaybackOrder: 2,
    });
    const visibleTransforms = () => Array.from(host.querySelectorAll<SVGGElement>('.archinsight-flow-token'))
      .filter((token) => token.getAttribute('visibility') === 'visible')
      .map((token) => token.getAttribute('transform'));
    expect(visibleTransforms()).toEqual(['translate(190 10)', 'translate(330 10)']);
    expect(host.querySelectorAll('.archinsight-flow-step-active')).toHaveLength(2);
    expect(dispose.previous().status).toBe('paused');
    expect(visibleTransforms()).toEqual(['translate(50 10)']);
    expect(dispose.next().status).toBe('paused');
    expect(visibleTransforms()).toEqual(['translate(190 10)', 'translate(330 10)']);
    dispose.close();
  });

  it('keeps the token hidden for the straight-line travel time through components', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward')}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 2, 'forward')}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 3, 'reverse')}"><path /></g>
    </svg>`;
    const paths = Array.from(host.querySelectorAll<SVGPathElement>('path'));
    paths.forEach((path, index) => {
      const startX = index * 140;
      path.getTotalLength = () => 100;
      path.getPointAtLength = (length) => ({ x: startX + length, y: 10 } as DOMPoint);
    });
    let callback: FrameRequestCallback | undefined;
    let time = 0;
    const dispose = startFlowPlayback(host, 'checkout', {
      speedUnitsPerSecond: 1_000,
      now: () => time,
      requestFrame: (next) => { callback = next; return 1; },
      cancelFrame: vi.fn(),
    });
    const token = (ordinal: string) => Array.from(host.querySelectorAll<SVGGElement>('.archinsight-flow-token'))
      .find((candidate) => candidate.textContent === ordinal)!;

    time = 99;
    callback?.(time);
    expect(token('1').getAttribute('visibility')).toBe('visible');
    expect(token('1').getAttribute('transform')).toBe('translate(99 10)');

    time = 100;
    callback?.(time);
    expect(Array.from(host.querySelectorAll('.archinsight-flow-token'))
      .every((candidate) => candidate.getAttribute('visibility') === 'hidden')).toBe(true);

    time = 139;
    callback?.(time);
    expect(token('2').getAttribute('visibility')).toBe('hidden');

    time = 140;
    callback?.(time);
    expect(token('2').getAttribute('visibility')).toBe('visible');
    expect(token('2').getAttribute('transform')).toBe('translate(140 10)');

    time = 380;
    callback?.(time);
    expect(token('3').getAttribute('visibility')).toBe('visible');
    expect(token('3').getAttribute('transform')).toBe('translate(380 10)');
    dispose.close();
  });

  it('keeps the base speed on ordinary paths and hidden transitions', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward')}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 2, 'forward')}"><path /></g>
    </svg>`;
    const [shortPath, longPath] = Array.from(host.querySelectorAll<SVGPathElement>('path'));
    shortPath!.getTotalLength = () => 50;
    shortPath!.getPointAtLength = (length) => ({ x: length, y: 10 } as DOMPoint);
    longPath!.getTotalLength = () => 150;
    longPath!.getPointAtLength = (length) => ({ x: 100 + length, y: 10 } as DOMPoint);
    let callback: FrameRequestCallback | undefined;
    let time = 0;
    const dispose = startFlowPlayback(host, 'checkout', {
      speedUnitsPerSecond: 1_000,
      now: () => time,
      requestFrame: (next) => { callback = next; return 1; },
      cancelFrame: vi.fn(),
    });
    const token = (ordinal: string) => Array.from(host.querySelectorAll<SVGGElement>('.archinsight-flow-token'))
      .find((candidate) => candidate.textContent === ordinal)!;

    time = 25;
    callback?.(time);
    expect(token('1').getAttribute('transform')).toBe('translate(25 10)');

    time = 75;
    callback?.(time);
    expect(token('1').getAttribute('visibility')).toBe('hidden');
    expect(token('2').getAttribute('visibility')).toBe('hidden');

    time = 125;
    callback?.(time);
    expect(token('2').getAttribute('transform')).toBe('translate(125 10)');
    dispose.close();
  });

  it('uses the same base speed across flows with ordinary path lengths', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward')}"><path /></g>
      <g class="edge ${flowStepClassToken('refund', 1, 'forward')}"><path /></g>
    </svg>`;
    const [shortPath, longPath] = Array.from(host.querySelectorAll<SVGPathElement>('path'));
    shortPath!.getTotalLength = () => 60;
    shortPath!.getPointAtLength = (length) => ({ x: length, y: 10 } as DOMPoint);
    longPath!.getTotalLength = () => 180;
    longPath!.getPointAtLength = (length) => ({ x: 200 + length, y: 10 } as DOMPoint);
    let checkoutFrame: FrameRequestCallback | undefined;
    let refundFrame: FrameRequestCallback | undefined;
    let time = 0;
    const checkout = startFlowPlayback(host, 'checkout', {
      now: () => time,
      requestFrame: (next) => { checkoutFrame = next; return 1; },
      cancelFrame: vi.fn(),
    });
    const refund = startFlowPlayback(host, 'refund', {
      now: () => time,
      requestFrame: (next) => { refundFrame = next; return 2; },
      cancelFrame: vi.fn(),
    });

    time = 125;
    checkoutFrame?.(time);
    refundFrame?.(time);
    expect(translationX(host.querySelector(
      `.${flowStepClassToken('checkout', 1, 'forward')} .archinsight-flow-token`,
    ))).toBeCloseTo(31.25);
    expect(translationX(host.querySelector(
      `.${flowStepClassToken('refund', 1, 'forward')} .archinsight-flow-token`,
    ))).toBeCloseTo(231.25);

    checkout.close();
    refund.close();
  });

  it.each([
    { length: 1_000, durationMs: 4_000 },
    { length: 1_250, durationMs: 5_000 },
    { length: 2_500, durationMs: 5_000 },
    { length: 3_750, durationMs: 5_000 },
    { length: 6_000, durationMs: 8_000 },
  ])('travels $length units of an edge in $durationMs ms', ({ length, durationMs }) => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg"><g class="edge ${flowStepClassToken('checkout', 1, 'forward')}"><path /></g></svg>`;
    const path = host.querySelector<SVGPathElement>('path')!;
    path.getTotalLength = () => length;
    path.getPointAtLength = (distance) => ({ x: distance, y: 10 } as DOMPoint);
    let callback: FrameRequestCallback | undefined;
    let time = 0;
    const playback = startFlowPlayback(host, 'checkout', {
      now: () => time,
      requestFrame: (next) => { callback = next; return 1; },
      cancelFrame: vi.fn(),
    });
    const token = host.querySelector('.archinsight-flow-token');

    time = durationMs / 2;
    callback?.(time);
    expect(translationX(token)).toBeCloseTo(length / 2);

    time = durationMs;
    callback?.(time);
    expect(translationX(token)).toBe(0);
    playback.close();
  });

  it.each([
    { length: 2_500, sampleMs: 2_000, positions: [500, 1_250], durationMs: 4_000 },
    { length: 6_000, sampleMs: 6_000, positions: [1_000, 1_500], durationMs: 8_000 },
  ])('synchronizes parallel arrivals within the speed limit for a $length-unit edge', ({ length, sampleMs, positions, durationMs }) => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward', 1, false)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'reverse', 1, false)}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 2, 'forward', 2, false)}"><path /></g>
    </svg>`;
    const lengths = [1_000, length, 100];
    host.querySelectorAll<SVGPathElement>('path').forEach((path, index) => {
      path.getTotalLength = () => lengths[index]!;
      path.getPointAtLength = (distance) => ({ x: distance, y: 10 } as DOMPoint);
    });
    let callback: FrameRequestCallback | undefined;
    let time = 0;
    const playback = startFlowPlayback(host, 'checkout', {
      now: () => time,
      requestFrame: (next) => { callback = next; return 1; },
      cancelFrame: vi.fn(),
    });
    const visiblePositions = () => Array.from(host.querySelectorAll('.archinsight-flow-token[visibility="visible"]'))
      .map(translationX);

    time = sampleMs;
    callback?.(time);
    expect(visiblePositions()).toEqual(positions);

    time = durationMs;
    callback?.(time);
    expect(visiblePositions()).toEqual([0]);
    playback.close();
  });

  it('decorates every visible step when one edge is reused by the flow', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg"><g class="edge ${flowStepClassToken('checkout', 1, 'forward')} ${flowStepClassToken('checkout', 3, 'reverse')}"><path /></g></svg>`;
    const path = host.querySelector('path') as SVGPathElement;
    path.getTotalLength = () => 10;
    path.getPointAtLength = () => ({ x: 5, y: 4 } as DOMPoint);

    const dispose = startFlowPlayback(host, 'checkout', {
      playing: false,
      focusedPlaybackOrder: 3,
      steps: [
        flowStep(1, 'request', 'src/API.ts', 'Sends request'),
        flowStep(3, undefined, undefined, 'Returns response'),
      ]
    });

    expect(host.querySelectorAll('.archinsight-flow-token')).toHaveLength(2);
    expect(host.querySelectorAll('.archinsight-flow-step-label')).toHaveLength(1);
    expect(host.querySelector('.archinsight-flow-step-label')?.textContent).toContain('request');
    expect(host.querySelector('.archinsight-flow-step-label')?.textContent).toContain('Returns response');
    expect(Array.from(host.querySelectorAll('.archinsight-flow-token'))
      .find((token) => token.textContent === '3')?.getAttribute('visibility')).toBe('visible');
    dispose.close();
  });

  it('places flow labels away from nodes and previously placed labels', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="node"><rect /></g>
      <g class="edge ${flowStepClassToken('checkout', 1, 'forward')}"><path /></g>
      <g class="edge ${flowStepClassToken('checkout', 2, 'forward')}"><path /></g>
    </svg>`;
    const blocker = host.querySelector<SVGGraphicsElement>('g.node')!;
    blocker.getBBox = () => ({ x: 35, y: 15, width: 30, height: 70 } as DOMRect);
    for (const path of host.querySelectorAll<SVGPathElement>('path')) {
      path.getTotalLength = () => 100;
      path.getPointAtLength = (length) => ({ x: length, y: 50 } as DOMPoint);
    }

    const dispose = startFlowPlayback(host, 'checkout', {
      playing: false,
      steps: [
        flowStep(1, 'request', undefined, undefined),
        flowStep(2, 'response', undefined, undefined),
      ],
    });

    const labels = Array.from(host.querySelectorAll<SVGGElement>('.archinsight-flow-step-label'))
      .map(playbackLabelRect);
    expect(labels).toHaveLength(2);
    expect(overlapArea(labels[0]!, labels[1]!)).toBe(0);
    expect(labels.every((label) => overlapArea(label, { x: 29, y: 9, width: 42, height: 82 }) === 0)).toBe(true);
    dispose.close();
  });

  it('keeps flow labels inside the graph viewport on a top overlay layer', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
      <g class="graph">
        <g class="edge ${flowStepClassToken('checkout', 1, 'forward')}"><path /></g>
      </g>
    </svg>`;
    const graph = host.querySelector<SVGGElement>('g.graph')!;
    graph.getBBox = () => ({ x: 0, y: 0, width: 140, height: 100 } as DOMRect);
    const path = host.querySelector<SVGPathElement>('path')!;
    path.getTotalLength = () => 20;
    path.getPointAtLength = (length) => ({ x: length, y: 50 } as DOMPoint);

    const dispose = startFlowPlayback(host, 'checkout', {
      playing: false,
      steps: [flowStep(1, 'runLink', undefined, undefined)],
    });

    const layer = graph.querySelector<SVGGElement>(':scope > .archinsight-flow-playback-overlay');
    const label = layer?.querySelector<SVGGElement>('.archinsight-flow-step-label');
    expect(layer).not.toBeNull();
    expect(host.querySelector('g.edge > .archinsight-flow-step-label')).toBeNull();
    expect(playbackLabelRect(label!)).toMatchObject({ x: 6 });
    const rect = playbackLabelRect(label!);
    expect(rect.x + rect.width).toBeLessThanOrEqual(134);
    expect(rect.y).toBeGreaterThanOrEqual(6);
    expect(rect.y + rect.height).toBeLessThanOrEqual(94);

    dispose.close();
    expect(graph.querySelector('.archinsight-flow-playback-overlay')).toBeNull();
  });

  it('uses static numbered tokens instead of continuous motion when reduced motion is requested', () => {
    const host = document.createElement('div');
    host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg"><g class="edge ${flowStepClassToken('checkout', 2, 'forward')}"><path /></g></svg>`;
    const path = host.querySelector('path') as SVGPathElement;
    path.getTotalLength = () => 10;
    path.getPointAtLength = () => ({ x: 5, y: 4 } as DOMPoint);
    const requestFrame = vi.fn(() => 1);
    const dispose = startFlowPlayback(host, 'checkout', { reducedMotion: true, focusedPlaybackOrder: 2, requestFrame });
    expect(requestFrame).not.toHaveBeenCalled();
    expect(host.querySelector('.archinsight-flow-token')?.getAttribute('transform')).toBe('translate(5 4)');
    expect(host.querySelector('.archinsight-flow-token')?.textContent).toBe('2');
    dispose.close();
  });
});

function startFlowPlayback(
  host: Element,
  flowId: string,
  options: FlowPlaybackOptions & { readonly steps?: readonly FlowSequenceStep[] } = {},
) {
  const { steps = [], ...controllerOptions } = options;
  const path = resolveFlowPlaybackPath(host, flowId, steps);
  return createFlowPlaybackController(path, controllerOptions);
}

function diagram(id: string, title: string, description: string): FlowSequenceDiagram {
  return { id, title, description, sourceIdentity: `${id}.ai`, participants: [], steps: [] };
}

function flowStep(
  ordinal: number,
  codeSymbol: string | undefined,
  codeSource: string | undefined,
  description: string | undefined,
): FlowSequenceStep {
  return {
    id: `step-${ordinal}`,
    ordinal,
    source: 'customer',
    target: 'api',
    label: codeSymbol ?? '',
    ...(codeSymbol === undefined ? {} : { codeSymbol }),
    ...(codeSource === undefined ? {} : { codeSource }),
    ...(description === undefined ? {} : { description }),
    type: 'wire',
    operator: '->',
    authoredOperator: '->',
    traversalDirection: ordinal === 3 ? 'reverse' : 'forward',
    asynchronous: false,
    conformance: 'local',
    matchedEdgeIds: [],
    attributes: {},
  };
}

function playbackLabelRect(label: SVGGElement): { x: number; y: number; width: number; height: number } {
  const transform = label.getAttribute('transform')?.match(/^translate\(([-\d.]+) ([-\d.]+)\)$/);
  const background = label.querySelector<SVGForeignObjectElement>('.archinsight-flow-step-label-background')!;
  const centerX = Number(transform?.[1]);
  return {
    x: centerX + Number(background.getAttribute('x')),
    y: Number(transform?.[2]),
    width: Number(background.getAttribute('width')),
    height: Number(background.getAttribute('height')),
  };
}

function translationX(element: Element | null): number {
  return Number(element?.getAttribute('transform')?.match(/^translate\(([-\d.]+) /)?.[1]);
}

function overlapArea(
  left: { x: number; y: number; width: number; height: number },
  right: { x: number; y: number; width: number; height: number },
): number {
  const width = Math.max(0, Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x));
  const height = Math.max(0, Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y));
  return width * height;
}
