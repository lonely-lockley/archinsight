<script lang="ts">
  import { afterUpdate, onDestroy, onMount, tick } from 'svelte';
  import { WheelGestures, type WheelEventState } from 'wheel-gestures';
  import {
    canonicalDiagramElementId,
    diagramElementMetadata,
    parseRenderIdentity,
    flowInfrastructureImpactsFromClasses,
    type DiagramQuickActionMetadata,
    type FlowInfrastructureImpactMetadata,
    type FlowInfrastructureImpact,
    type FlowSequenceDiagram
  } from '@insight/language/diagram-viewer-runtime';
  import DiagramQuickActions from './DiagramQuickActions.svelte';
  import { dragDiagramViewport } from './diagram-drag-pan.js';
  import type { DeploymentMode, DiagramQuickActionAnchor, DiagramQuickActionId, FindPathMode, IsolateMode } from './diagram-quick-actions';
  import { sanitizeSvg } from './svg-sanitizer';
  import type { SourceLocation } from './workspace-types';
  import type { DiagramDiffPickerState } from './versioned-diagram-diff';
  import type { DiagramNotice } from '@archinsight/contracts';
  import DiagramNoticePanel from './DiagramNoticePanel.svelte';
  import {
    createDiagramWheelClassifier,
    diagramWheelDecisionDelay,
    scaleFromWheel,
    type DiagramWheelMotion
  } from './diagram-viewport-gestures';
  import {
    diagramTransitionSnapshot,
    namespaceSvgIds,
    updateDiagramTransitionHistory,
    type DiagramTransition,
    type DiagramTransitionRequest,
    type DiagramTransitionSnapshot
  } from './diagram-transitions';
  import type { DiagramMode } from './workspace-types';
  import FlowPicker from './FlowPicker.svelte';
  import { flowIdsForEdge, hasEdgeFlows } from '@insight/language/flow-render-identity';
  import { selectFlowDiagrams } from './flow-picker-model';
  import { createFlowPlaybackController, resolveFlowPlaybackPath, type FlowPlaybackController } from './flow-playback';
  import AffectedFlowsPicker from './AffectedFlowsPicker.svelte';

  export let svg: string | undefined;
  export let diagramIdentity = 'diagram';
  export let diagramMode: DiagramMode = 'c1';
  export let transitionRequest: DiagramTransitionRequest | undefined = undefined;
  export let notice: DiagramNotice | undefined = undefined;
  export let scale = 1;
  export let fit = false;
  export let allowParentScroll = false;
  export let onVisibleScaleChange: (scale: number) => void = () => {};
  export let onScaleChange: (scale: number) => void = () => {};
  export let onOpenDeclaration: (declaration: SourceLocation) => void = () => {};
  export let quickActionMetadata: DiagramQuickActionMetadata = {};
  export let findPathMode: FindPathMode = { status: 'idle' };
  export let isolateMode: IsolateMode = { status: 'idle' };
  export let deploymentMode: DeploymentMode = { status: 'idle' };
  export let deploymentEnvironments: readonly { readonly id: string; readonly name?: string }[] = [];
  export let deploymentEnvironment: string | undefined = undefined;
  export let deploymentPickerOpen = false;
  export let deploymentPickerAnchor: DiagramQuickActionAnchor | undefined = undefined;
  export let versioningAvailable = false;
  export let declarationNavigationAvailable = true;
  export let diffPickerState: DiagramDiffPickerState = { status: 'closed' };
  export let diffPickerAnchor: DiagramQuickActionAnchor | undefined = undefined;
  export let onSelectDeploymentEnvironment: (environment: string) => void = () => {};
  export let onCloseDeploymentPicker: () => void = () => {};
  export let onSelectDiffRevision: (side: 'before' | 'after', revision: string) => void = () => {};
  export let onCompareDiff: () => void = () => {};
  export let onCloseDiffPicker: () => void = () => {};
  export let onDiagramQuickAction: (action: DiagramQuickActionId, elementId: string, anchor?: DiagramQuickActionAnchor) => void = () => {};
  export let onSelectPathTarget: (elementId: string) => void = () => {};
  export let flowDiagrams: readonly FlowSequenceDiagram[] = [];
  export let selectedFlowId: string | undefined = undefined;
  export let sequenceFlow: FlowSequenceDiagram | undefined = undefined;
  export let onSelectFlow: (flowId: string | undefined) => void = () => {};
  export let onOpenFlowSource: (flowId: string) => void = () => {};
  export let onFlowPlaybackControllerChange: (controller: FlowPlaybackController | undefined) => void = () => {};
  export let infrastructureFlowImpacts: FlowInfrastructureImpactMetadata = {};

  type DiagramCameraSnapshot = {
    readonly scrollLeft: number;
    readonly scrollTop: number;
    readonly scale: number;
    readonly fit: boolean;
    readonly focalClientX: number;
    readonly focalClientY: number;
  };

  type PendingCameraUpdate =
    | { readonly kind: 'align'; readonly anchorIds: readonly string[]; readonly focalClientX: number; readonly focalClientY: number }
    | { readonly kind: 'restore'; readonly snapshot: DiagramCameraSnapshot };

  type OutgoingTransitionGeometry = {
    readonly viewportLeft: number;
    readonly viewportTop: number;
    readonly width: number;
    readonly height: number;
    readonly anchorClientX: number;
    readonly anchorClientY: number;
    readonly originX: number;
    readonly originY: number;
  };

  let previewPane: HTMLDivElement;
  let svgHost: HTMLDivElement;
  let resizeObserver: ResizeObserver | undefined;
  let clickHandlerHost: HTMLDivElement | undefined;
  let lastReportedScale = Number.NaN;
  let naturalWidth = 0;
  let naturalHeight = 0;
  let selectedElementId: string | undefined;
  let lastSvgViewportToken: string | undefined;
  let svgViewportGeneration = 0;
  let wheelFlushHandle: number | undefined;
  let releaseWheelObservation: (() => void) | undefined;
  let releaseWheelListener: (() => void) | undefined;
  let viewportUpdates = Promise.resolve();
  let destroyed = false;
  let lastDiagramIdentity: string | undefined;
  let lastDisplayedSvg: string | undefined;
  let transitionHistory: readonly DiagramTransitionSnapshot[] = [];
  let outgoingSvg: string | undefined;
  let outgoingTransitionStyle = '';
  let incomingTransitionStyle = '';
  let pendingTransition: DiagramTransition | undefined;
  let activeTransition: DiagramTransition | undefined;
  let transitionPending = false;
  let transitionTimer: number | undefined;
  let transitionGeneration = 0;
  let outgoingGeometry: OutgoingTransitionGeometry | undefined;
  let cameraHistory: DiagramCameraSnapshot[] = [];
  let pendingCameraUpdate: PendingCameraUpdate | undefined;
  let lastTransitionRequestId = 0;
  const wheelClassifier = createDiagramWheelClassifier();
  let flowPlaybackController: FlowPlaybackController | undefined;
  let playbackToken: string | undefined;
  let edgeFlowPicker: { readonly flowIds: readonly string[]; readonly left: number; readonly top: number } | undefined;
  let infrastructureFlowPicker: { readonly impacts: readonly FlowInfrastructureImpact[]; readonly left: number; readonly top: number } | undefined;
  const edgeHitTolerance = 3;
  const registeredEdgePaths = new WeakSet<SVGPathElement>();

  $: diagramWidth = naturalWidth > 0 ? `${naturalWidth * Math.max(scale, 0.01)}px` : 'auto';
  $: diagramHeight = naturalHeight > 0 ? `${naturalHeight * Math.max(scale, 0.01)}px` : 'auto';
  $: sanitizedSvg = sanitizeSvg(svg, { generatedStyles: sequenceFlow !== undefined });
  $: transitionSnapshot = diagramTransitionSnapshot(diagramMode, findPathMode, isolateMode, deploymentMode);
  $: svgViewportToken = `${diagramIdentity}\u0000${sanitizedSvg ?? ''}`;
  $: {
    if (svgViewportToken !== lastSvgViewportToken) {
      infrastructureFlowPicker = undefined;
      const identityChanged = lastDiagramIdentity !== diagramIdentity;
      const previousSvg = lastDisplayedSvg;
      lastDiagramIdentity = diagramIdentity;
      lastDisplayedSvg = sanitizedSvg;
      lastSvgViewportToken = svgViewportToken;
      const inferredTransition = prepareTransitionHistory(transitionSnapshot, identityChanged);
      const requested = transitionRequest !== undefined
          && transitionRequest.id !== lastTransitionRequestId
          && (transitionRequest.expiresAt === undefined || transitionRequest.expiresAt >= Date.now())
        ? transitionRequest.transition
        : undefined;
      if (transitionRequest !== undefined) lastTransitionRequestId = transitionRequest.id;
      const transition = identityChanged ? undefined : requested ?? inferredTransition;
      prepareVisualTransition(previousSvg, transition, identityChanged);
      naturalWidth = 0;
      naturalHeight = 0;
      lastReportedScale = Number.NaN;
      void syncReplacedSvgViewport(++svgViewportGeneration);
    }
  }

  onMount(() => {
    resizeObserver = new ResizeObserver(() => reportVisibleScale());
    if (previewPane instanceof Element) {
      resizeObserver.observe(previewPane);
    }
    if (svgHost instanceof Element) {
      resizeObserver.observe(svgHost);
    }
    reportVisibleScale();
    const wheelGestures = WheelGestures({ preventWheelAction: false, reverseSign: false });
    releaseWheelListener = wheelGestures.on('wheel', handleWheelGesture);
    releaseWheelObservation = wheelGestures.observe(previewPane);
  });

  afterUpdate(() => {
    syncSvgClickHandler();
    registerEdgeInteractionTargets();
    syncDiagramNodeState();
    syncFlowPlayback();
    void tick().then(reportVisibleScale);
  });

  onDestroy(() => {
    destroyed = true;
    cancelVisualTransition();
    clearWheelFlush();
    releaseWheelListener?.();
    releaseWheelObservation?.();
    resizeObserver?.disconnect();
    clickHandlerHost?.removeEventListener('click', handleSvgClick);
    clickHandlerHost?.removeEventListener('pointerdown', handleSvgPointerDown);
    flowPlaybackController?.close();
    onFlowPlaybackControllerChange(undefined);
  });

  function handleWheelGesture(state: WheelEventState): void {
    if (state.isEnding) {
      clearWheelFlush();
      wheelClassifier.reset();
      return;
    }
    if (sanitizedSvg === undefined || notice !== undefined || state.axisDelta.every((delta) => delta === 0)) {
      return;
    }

    const modifierZoom = state.event.ctrlKey === true || state.event.metaKey === true;
    if (allowParentScroll && !modifierZoom) {
      if (state.event.shiftKey) {
        state.event.preventDefault?.();
        previewPane.scrollLeft += state.axisDelta[0];
        previewPane.scrollTop += state.axisDelta[1];
      }
      return;
    }
    state.event.preventDefault?.();
    const paneBounds = previewPane.getBoundingClientRect();
    const classification = wheelClassifier.feed({
      rawDeltaX: state.event.deltaX,
      rawDeltaY: state.event.deltaY,
      deltaMode: state.event.deltaMode,
      deltaX: state.axisDelta[0],
      deltaY: state.axisDelta[1],
      clientX: finiteNumber(state.event.clientX, paneBounds.left + paneBounds.width / 2),
      clientY: finiteNumber(state.event.clientY, paneBounds.top + paneBounds.height / 2),
      timeStamp: state.event.timeStamp,
      modifierZoom
    });
    if (classification.pending) {
      scheduleWheelFlush();
      return;
    }
    clearWheelFlush();
    if (classification.motion !== undefined) applyWheelMotion(classification.motion);
  }

  function scheduleWheelFlush(): void {
    clearWheelFlush();
    wheelFlushHandle = window.setTimeout(() => {
      wheelFlushHandle = undefined;
      const motion = wheelClassifier.flush();
      if (motion !== undefined) applyWheelMotion(motion);
    }, diagramWheelDecisionDelay);
  }

  function clearWheelFlush(): void {
    if (wheelFlushHandle === undefined) return;
    window.clearTimeout(wheelFlushHandle);
    wheelFlushHandle = undefined;
  }

  function applyWheelMotion(motion: DiagramWheelMotion): void {
    if (motion.intent === 'pan') {
      previewPane.scrollLeft += motion.deltaX;
      previewPane.scrollTop += motion.deltaY;
      return;
    }
    viewportUpdates = viewportUpdates.then(() => zoomAt(motion));
  }

  async function zoomAt(motion: DiagramWheelMotion): Promise<void> {
    const element = svgHost?.querySelector('svg');
    if (!(element instanceof SVGSVGElement) || previewPane?.isConnected !== true) return;
    const before = element.getBoundingClientRect();
    if (before.width <= 0 || before.height <= 0) return;

    const currentScale = fit
      ? (Number.isFinite(lastReportedScale) ? lastReportedScale : fittedScale(element))
      : Math.max(scale, 0.01);
    const nextScale = scaleFromWheel(currentScale, motion.deltaY);
    if (Math.abs(nextScale - currentScale) < 0.0001) return;

    const anchorX = (motion.clientX - before.left) / before.width;
    const anchorY = (motion.clientY - before.top) / before.height;
    onScaleChange(nextScale);
    await tick();
    if (destroyed || previewPane?.isConnected !== true) return;

    const updatedElement = svgHost?.querySelector('svg');
    if (!(updatedElement instanceof SVGSVGElement)) return;
    const after = updatedElement.getBoundingClientRect();
    previewPane.scrollLeft += after.left + anchorX * after.width - motion.clientX;
    previewPane.scrollTop += after.top + anchorY * after.height - motion.clientY;
  }

  function finiteNumber(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  function reportVisibleScale(): void {
    const element = svgHost?.querySelector('svg');
    if (!(element instanceof SVGSVGElement)) {
      return;
    }
    updateNaturalSize(element);
    const visibleScale = fit ? fittedScale(element) : Math.max(scale, 0.01);
    if (!Number.isFinite(visibleScale) || visibleScale <= 0 || Math.abs(visibleScale - lastReportedScale) < 0.001) {
      return;
    }
    lastReportedScale = visibleScale;
    onVisibleScaleChange(visibleScale);
  }

  async function syncReplacedSvgViewport(generation: number): Promise<void> {
    const previousScrollLeft = previewPane?.scrollLeft ?? 0;
    const previousScrollTop = previewPane?.scrollTop ?? 0;
    const cameraUpdate = pendingCameraUpdate;
    if (cameraUpdate?.kind === 'restore' && !cameraUpdate.snapshot.fit
        && Math.abs(cameraUpdate.snapshot.scale - scale) >= 0.001) {
      onScaleChange(cameraUpdate.snapshot.scale);
    }
    await tick();
    if (generation !== svgViewportGeneration) return;
    reportVisibleScale();
    await tick();
    if (generation !== svgViewportGeneration || previewPane?.isConnected !== true || svgHost?.isConnected !== true) return;
    const maxScrollLeft = Math.max(0, svgHost.scrollWidth - previewPane.clientWidth);
    const maxScrollTop = Math.max(0, svgHost.scrollHeight - previewPane.clientHeight);
    if (cameraUpdate?.kind === 'restore') {
      previewPane.scrollLeft = clampScroll(cameraUpdate.snapshot.scrollLeft, maxScrollLeft);
      previewPane.scrollTop = clampScroll(cameraUpdate.snapshot.scrollTop, maxScrollTop);
    } else {
      previewPane.scrollLeft = clampScroll(previousScrollLeft, maxScrollLeft);
      previewPane.scrollTop = clampScroll(previousScrollTop, maxScrollTop);
      if (cameraUpdate?.kind === 'align') {
        alignCameraToFocalPoint(cameraUpdate, maxScrollLeft, maxScrollTop);
      }
    }
    if (pendingCameraUpdate === cameraUpdate) pendingCameraUpdate = undefined;
    activateVisualTransition(generation);
  }

  function alignCameraToFocalPoint(
    update: Extract<PendingCameraUpdate, { readonly kind: 'align' }>,
    maxScrollLeft: number,
    maxScrollTop: number
  ): void {
    const element = svgHost?.querySelector('svg');
    if (!(element instanceof SVGSVGElement)) return;
    const anchor = transitionAnchorPoint(svgHost, update.anchorIds, element.getBoundingClientRect());
    previewPane.scrollLeft = clampScroll(
      previewPane.scrollLeft + anchor.x - update.focalClientX,
      maxScrollLeft
    );
    previewPane.scrollTop = clampScroll(
      previewPane.scrollTop + anchor.y - update.focalClientY,
      maxScrollTop
    );
  }

  function clampScroll(value: number, maximum: number): number {
    return Math.max(0, Math.min(value, maximum));
  }

  function prepareTransitionHistory(
    next: DiagramTransitionSnapshot,
    identityChanged: boolean
  ): DiagramTransition | undefined {
    if (identityChanged) {
      transitionHistory = [next];
      return undefined;
    }
    const update = updateDiagramTransitionHistory(transitionHistory, next);
    transitionHistory = update.history;
    return update.transition;
  }

  function prepareVisualTransition(
    previousSvg: string | undefined,
    transition: DiagramTransition | undefined,
    identityChanged: boolean
  ): void {
    cancelVisualTransition();
    pendingCameraUpdate = undefined;
    if (identityChanged) cameraHistory = [];
    if (identityChanged || previousSvg === undefined || sanitizedSvg === undefined
        || transition === undefined) return;
    const element = svgHost?.querySelector('svg');
    if (!(element instanceof SVGSVGElement) || !(previewPane instanceof HTMLElement)) return;
    const svgBounds = element.getBoundingClientRect();
    const paneBounds = previewPane.getBoundingClientRect();
    if (svgBounds.width <= 0 || svgBounds.height <= 0) return;
    const renderedAnchor = transitionAnchorPoint(svgHost, transitionAnchorIds(transition), svgBounds);
    pendingCameraUpdate = prepareCameraUpdate(transition, renderedAnchor, element);
    const anchor = pendingCameraUpdate?.kind === 'restore'
      ? {
          x: pendingCameraUpdate.snapshot.focalClientX,
          y: pendingCameraUpdate.snapshot.focalClientY
        }
      : renderedAnchor;
    if (reducedMotionRequested()) return;
    outgoingGeometry = {
      viewportLeft: svgBounds.left - paneBounds.left,
      viewportTop: svgBounds.top - paneBounds.top,
      width: svgBounds.width,
      height: svgBounds.height,
      anchorClientX: anchor.x,
      anchorClientY: anchor.y,
      originX: ((anchor.x - svgBounds.left) / svgBounds.width) * 100,
      originY: ((anchor.y - svgBounds.top) / svgBounds.height) * 100
    };
    outgoingSvg = namespaceSvgIds(previousSvg, `archinsight-leaving-${++transitionGeneration}`);
    pendingTransition = transition;
    transitionPending = true;
    refreshOutgoingTransitionStyle();
  }

  function prepareCameraUpdate(
    transition: DiagramTransition,
    focalPoint: { readonly x: number; readonly y: number },
    element: SVGSVGElement
  ): PendingCameraUpdate | undefined {
    if (transition.kind === 'level') return undefined;
    if (transition.direction === 'backward') {
      const snapshot = cameraHistory.pop();
      return snapshot === undefined ? undefined : { kind: 'restore', snapshot };
    }
    cameraHistory.push({
      scrollLeft: previewPane.scrollLeft,
      scrollTop: previewPane.scrollTop,
      scale: fit ? fittedScale(element) : Math.max(scale, 0.01),
      fit,
      focalClientX: focalPoint.x,
      focalClientY: focalPoint.y
    });
    return {
      kind: 'align',
      anchorIds: transitionAnchorIds(transition),
      focalClientX: focalPoint.x,
      focalClientY: focalPoint.y
    };
  }

  function activateVisualTransition(generation: number): void {
    if (generation !== svgViewportGeneration || pendingTransition === undefined || outgoingGeometry === undefined) return;
    const element = svgHost?.querySelector('svg');
    if (!(element instanceof SVGSVGElement)) {
      cancelVisualTransition();
      return;
    }
    const bounds = element.getBoundingClientRect();
    const anchor = transitionAnchorPoint(svgHost, transitionAnchorIds(pendingTransition), bounds);
    const sharedFocalPoint = pendingTransition.kind === 'drill'
      ? { x: outgoingGeometry.anchorClientX, y: outgoingGeometry.anchorClientY }
      : anchor;
    const shiftX = pendingTransition.kind === 'drill' ? 0 : outgoingGeometry.anchorClientX - anchor.x;
    const shiftY = pendingTransition.kind === 'drill' ? 0 : outgoingGeometry.anchorClientY - anchor.y;
    incomingTransitionStyle = [
      `--diagram-transition-origin-x: ${percentWithin(sharedFocalPoint.x, bounds.left, bounds.width)}%`,
      `--diagram-transition-origin-y: ${percentWithin(sharedFocalPoint.y, bounds.top, bounds.height)}%`,
      `--diagram-transition-shift-x: ${shiftX}px`,
      `--diagram-transition-shift-y: ${shiftY}px`,
      `--diagram-transition-duration: ${transitionDuration(pendingTransition)}ms`
    ].join('; ');
    refreshOutgoingTransitionStyle();
    activeTransition = pendingTransition;
    pendingTransition = undefined;
    transitionPending = false;
    transitionTimer = window.setTimeout(cancelVisualTransition, transitionDuration(activeTransition) + 60);
  }

  function refreshOutgoingTransitionStyle(): void {
    if (outgoingGeometry === undefined || !(previewPane instanceof HTMLElement)) return;
    outgoingTransitionStyle = [
      `left: ${previewPane.scrollLeft + outgoingGeometry.viewportLeft}px`,
      `top: ${previewPane.scrollTop + outgoingGeometry.viewportTop}px`,
      `width: ${outgoingGeometry.width}px`,
      `height: ${outgoingGeometry.height}px`,
      `--diagram-transition-origin-x: ${outgoingGeometry.originX}%`,
      `--diagram-transition-origin-y: ${outgoingGeometry.originY}%`,
      `--diagram-transition-duration: ${transitionDuration(pendingTransition ?? activeTransition)}ms`
    ].join('; ');
  }

  function cancelVisualTransition(): void {
    if (transitionTimer !== undefined) window.clearTimeout(transitionTimer);
    transitionTimer = undefined;
    pendingTransition = undefined;
    activeTransition = undefined;
    transitionPending = false;
    outgoingSvg = undefined;
    outgoingGeometry = undefined;
    outgoingTransitionStyle = '';
    incomingTransitionStyle = '';
  }

  function transitionAnchorPoint(
    host: Element | undefined,
    anchorIds: readonly string[],
    fallback: DOMRect
  ): { x: number; y: number } {
    if (host !== undefined && anchorIds.length > 0) {
      const canonicalIds = new Set(anchorIds.map(canonicalDiagramElementId));
      const bounds = Array.from(host.querySelectorAll<SVGGElement>('g[id]'))
        .filter((group) => {
          const identity = parseRenderIdentity(group.id);
          const elementId = identity?.provenance[0];
          return elementId !== undefined && canonicalIds.has(canonicalDiagramElementId(elementId));
        })
        .map((group) => group.getBoundingClientRect())
        .filter((candidate) => candidate.width > 0 && candidate.height > 0);
      if (bounds.length > 0) {
        return {
          x: bounds.reduce((sum, candidate) => sum + candidate.left + candidate.width / 2, 0) / bounds.length,
          y: bounds.reduce((sum, candidate) => sum + candidate.top + candidate.height / 2, 0) / bounds.length
        };
      }
    }
    return { x: fallback.left + fallback.width / 2, y: fallback.top + fallback.height / 2 };
  }

  function percentWithin(point: number, start: number, size: number): number {
    return size <= 0 ? 50 : Math.max(0, Math.min(100, ((point - start) / size) * 100));
  }

  function transitionDuration(transition: DiagramTransition | undefined): number {
    if (transition?.kind === 'drill') return 520;
    if (transition?.kind === 'deployment') return 460;
    if (transition?.kind === 'level') return 390;
    if (transition?.kind === 'isolate') return 360;
    if (transition?.kind === 'path') return 330;
    return 0;
  }

  function transitionAnchorIds(transition: DiagramTransition): readonly string[] {
    return transition.kind === 'level' ? [] : transition.anchorIds;
  }

  function reducedMotionRequested(): boolean {
    return typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function fittedScale(element: SVGSVGElement): number {
    const natural = naturalSvgSize(element);
    const rendered = element.getBoundingClientRect();
    if (natural.width <= 0 || natural.height <= 0 || rendered.width <= 0 || rendered.height <= 0) {
      return Math.max(scale, 0.01);
    }
    return Math.min(rendered.width / natural.width, rendered.height / natural.height);
  }

  function naturalSvgSize(element: SVGSVGElement): { width: number; height: number } {
    const viewBox = element.viewBox.baseVal;
    if (viewBox.width > 0 && viewBox.height > 0) {
      return { width: viewBox.width, height: viewBox.height };
    }
    const width = element.width.baseVal.value;
    const height = element.height.baseVal.value;
    if (width > 0 && height > 0) {
      return { width, height };
    }
    const box = element.getBBox();
    return { width: box.width, height: box.height };
  }

  function updateNaturalSize(element: SVGSVGElement): void {
    const natural = naturalSvgSize(element);
    if (natural.width > 0 && natural.height > 0) {
      naturalWidth = natural.width;
      naturalHeight = natural.height;
    }
  }

  function syncSvgClickHandler(): void {
    if (clickHandlerHost === svgHost) {
      return;
    }
    clickHandlerHost?.removeEventListener('click', handleSvgClick);
    clickHandlerHost?.removeEventListener('pointerdown', handleSvgPointerDown);
    clickHandlerHost = svgHost;
    clickHandlerHost?.addEventListener('click', handleSvgClick);
    clickHandlerHost?.addEventListener('pointerdown', handleSvgPointerDown);
  }

  function registerEdgeInteractionTargets(): void {
    if (!(svgHost instanceof Element)) return;
    for (const edge of svgHost.querySelectorAll<SVGGElement>('g[id]')) {
      if (parseRenderIdentity(edge.id)?.kind !== 'edge' || !hasEdgeFlows(edge.classList)) continue;
      for (const path of edge.querySelectorAll<SVGPathElement>('path:not(.archinsight-edge-hit-target)')) {
        if (registeredEdgePaths.has(path)) continue;
        registeredEdgePaths.add(path);
        const hitTarget = path.cloneNode(false) as SVGPathElement;
        hitTarget.removeAttribute('id');
        hitTarget.removeAttribute('class');
        hitTarget.removeAttribute('marker-start');
        hitTarget.removeAttribute('marker-mid');
        hitTarget.removeAttribute('marker-end');
        hitTarget.setAttribute('class', 'archinsight-edge-hit-target');
        hitTarget.setAttribute('fill', 'none');
        hitTarget.setAttribute('stroke', 'transparent');
        hitTarget.setAttribute('stroke-dasharray', 'none');
        hitTarget.setAttribute('stroke-width', numberAttribute(edgeStrokeWidth(path) + edgeHitTolerance * 2));
        hitTarget.setAttribute('pointer-events', 'stroke');
        hitTarget.setAttribute('vector-effect', 'non-scaling-stroke');
        hitTarget.style.fill = 'none';
        hitTarget.style.stroke = 'transparent';
        hitTarget.style.strokeDasharray = 'none';
        hitTarget.style.strokeWidth = hitTarget.getAttribute('stroke-width')!;
        hitTarget.style.pointerEvents = 'stroke';
        hitTarget.style.vectorEffect = 'non-scaling-stroke';
        path.before(hitTarget);
      }
    }
  }

  function edgeStrokeWidth(path: SVGPathElement): number {
    const width = Number.parseFloat(path.getAttribute('stroke-width') ?? path.style.strokeWidth);
    return Number.isFinite(width) && width > 0 ? width : 1;
  }

  function numberAttribute(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/u, '').replace(/\.$/u, '');
  }

  function handleSvgPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || diagramBoundaryElementIdFromEvent(event) === undefined) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function handleSvgClick(event: MouseEvent): void {
    if (event.button !== 0) return;
    const boundaryElementId = diagramBoundaryElementIdFromEvent(event);
    if (boundaryElementId !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      if (findPathMode.status === 'idle') {
        selectedElementId = selectedElementId === boundaryElementId ? undefined : boundaryElementId;
        syncDiagramNodeState();
      }
      return;
    }
    const elementId = diagramElementIdFromEvent(event);
    if (findPathMode.status === 'selecting-target' && elementId !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      const item = diagramElementMetadata(quickActionMetadata, elementId);
      if (item?.pathEligible === true && item.canonicalElementId !== findPathMode.sourceId) {
        onSelectPathTarget(elementId);
      }
      return;
    }
    const infrastructureImpacts = findPathMode.status === 'idle' && elementId !== undefined
      ? affectedFlows(event, elementId) : [];
    if (infrastructureImpacts.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      const bounds = previewPane.getBoundingClientRect();
      infrastructureFlowPicker = {
        impacts: infrastructureImpacts,
        left: Math.max(8, event.clientX - bounds.left + previewPane.scrollLeft),
        top: Math.max(8, event.clientY - bounds.top + previewPane.scrollTop),
      };
      return;
    }
    const edgeFlowIds = diagramEdgeFlowIdsFromEvent(event);
    if (diagramEdgeFromEvent(event)) {
      event.preventDefault();
      event.stopPropagation();
      if (edgeFlowIds.length > 0) openEdgeFlowPicker(event, edgeFlowIds);
      return;
    }

    const declaration = declarationFromEvent(event);
    if (declaration !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      if (declarationNavigationAvailable) onOpenDeclaration(declaration);
      return;
    }
    if (elementId === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    selectedElementId = selectedElementId === elementId ? undefined : elementId;
    syncDiagramNodeState();
  }

  function affectedFlows(event: MouseEvent, elementId: string): readonly FlowInfrastructureImpact[] {
    const canonicalId = canonicalDiagramElementId(elementId);
    const node = eventElements(event).find((element) => element.classList.contains('archinsight-flow-impact'));
    const fromRoutes = node === undefined ? [] : flowInfrastructureImpactsFromClasses(canonicalId, node.classList, flowDiagrams);
    return fromRoutes.length > 0 ? fromRoutes : infrastructureFlowImpacts[elementId] ?? infrastructureFlowImpacts[canonicalId] ?? [];
  }

  function diagramElementIdFromEvent(event: MouseEvent): string | undefined {
    if (!(event.target instanceof Element)) return undefined;
    const candidates = eventElements(event);
    for (const current of candidates) {
      if (current === svgHost) break;
      if (current instanceof SVGGElement && current.id.length > 0) {
        const identity = parseRenderIdentity(current.id);
        if (identity?.kind === 'node') {
          const elementId = identity.provenance[0];
          if (elementId !== undefined && diagramElementMetadata(quickActionMetadata, elementId) !== undefined) {
            return elementId;
          }
        }
      }
    }
    return undefined;
  }

  function diagramBoundaryElementIdFromEvent(event: Event): string | undefined {
    for (const current of eventElements(event)) {
      if (current === svgHost) break;
      if (!(current instanceof SVGGElement) || current.id.length === 0) continue;
      const identity = parseRenderIdentity(current.id);
      if (identity === undefined) continue;
      const elementId = identity.provenance[0];
      return identity.kind === 'cluster' ? elementId : undefined;
    }
    return undefined;
  }

  function diagramEdgeFromEvent(event: Event): boolean {
    for (const current of eventElements(event)) {
      if (current === svgHost) break;
      if (current instanceof SVGGElement && current.id.length > 0
          && parseRenderIdentity(current.id)?.kind === 'edge') {
        return true;
      }
    }
    return false;
  }

  function diagramEdgeFlowIdsFromEvent(event: Event): readonly string[] {
    for (const current of eventElements(event)) {
      if (current === svgHost) break;
      if (!(current instanceof SVGGElement) || parseRenderIdentity(current.id)?.kind !== 'edge') continue;
      return flowIdsForEdge(current.classList, flowDiagrams);
    }
    return [];
  }

  function openEdgeFlowPicker(event: MouseEvent, flowIds: readonly string[]): void {
    const bounds = previewPane.getBoundingClientRect();
    edgeFlowPicker = {
      flowIds,
      left: Math.max(8, event.clientX - bounds.left + previewPane.scrollLeft),
      top: Math.max(8, event.clientY - bounds.top + previewPane.scrollTop),
    };
  }

  function syncFlowPlayback(): void {
    const selectedFlow = flowDiagrams.find(({ id }) => id === selectedFlowId);
    const stepLabelsToken = selectedFlow?.steps.map((step) => [
      step.ordinal,
      step.codeSymbol ?? step.attributes.codeSymbol?.[0] ?? step.label,
      step.codeSource ?? step.attributes.codeSource?.[0] ?? '',
      step.description ?? step.attributes.description?.[0] ?? '',
    ].join('\0')).join('\u0001') ?? '';
    const token = `${svgViewportToken}\0${selectedFlowId ?? ''}\0${stepLabelsToken}`;
    if (token === playbackToken) return;
    flowPlaybackController?.close();
    flowPlaybackController = undefined;
    onFlowPlaybackControllerChange(undefined);
    playbackToken = token;
    if (selectedFlowId !== undefined && svgHost instanceof Element) {
      const path = resolveFlowPlaybackPath(svgHost, selectedFlowId, selectedFlow?.steps);
      flowPlaybackController = createFlowPlaybackController(path);
      onFlowPlaybackControllerChange(flowPlaybackController);
    }
  }

  function eventElements(event: Event): Element[] {
    if (!(event.target instanceof Element)) return [];
    const composed = event.composedPath()
      .filter((candidate): candidate is Element => candidate instanceof Element);
    return composed.length > 0 ? composed : ancestorElements(event.target);
  }

  function ancestorElements(target: Element): Element[] {
    const elements: Element[] = [];
    let current: Element | null = target;
    while (current !== null) {
      elements.push(current);
      if (current === svgHost) break;
      current = current.parentElement;
    }
    return elements;
  }

  function syncDiagramNodeState(): void {
    if (!(svgHost instanceof Element)) return;
    for (const shape of svgHost.querySelectorAll('.archinsight-drillable-card')) {
      shape.classList.remove('archinsight-drillable-card');
    }
    for (const group of svgHost.querySelectorAll<SVGGElement>('g[id]')) {
      group.classList.remove(
        'archinsight-node-drillable',
        'archinsight-node-selected',
        'archinsight-path-source',
        'archinsight-path-target',
        'archinsight-path-compatible',
        'archinsight-path-incompatible'
      );
      const identity = parseRenderIdentity(group.id);
      if (identity === undefined || (identity.kind !== 'node' && identity.kind !== 'cluster')) continue;
      const elementId = identity.provenance[0];
      if (elementId === undefined
          || (identity.kind === 'node' && diagramElementMetadata(quickActionMetadata, elementId) === undefined)) continue;
      const canonical = canonicalDiagramElementId(elementId);
      const metadata = identity.kind === 'node' ? diagramElementMetadata(quickActionMetadata, elementId) : undefined;
      if (metadata?.hasChildren === true) {
        group.classList.add('archinsight-node-drillable');
        drillableCardShape(group)?.classList.add('archinsight-drillable-card');
      }
      if ((findPathMode.status === 'idle' && selectedElementId === elementId)
          || (isolateMode.status === 'showing-isolate' && canonical === isolateMode.elementId)
          || (deploymentMode.status === 'showing-deployment'
            && deploymentMode.focusElementIds.includes(canonical))) {
        group.classList.add('archinsight-node-selected');
      }
      if (findPathMode.status !== 'idle' && canonical === findPathMode.sourceId) {
        group.classList.add('archinsight-path-source');
      }
      if ((findPathMode.status === 'resolving-path' || findPathMode.status === 'showing-path')
          && canonical === findPathMode.targetId) {
        group.classList.add('archinsight-path-target');
      }
      if (findPathMode.status === 'selecting-target') {
        const item = diagramElementMetadata(quickActionMetadata, elementId);
        group.classList.add(item?.pathEligible === true && canonical !== findPathMode.sourceId
          ? 'archinsight-path-compatible'
          : 'archinsight-path-incompatible');
      }
    }
  }

  function drillableCardShape(group: SVGGElement): SVGElement | undefined {
    for (const child of Array.from(group.children)) {
      if (isCardShape(child)) return child;
      if (child.localName.toLowerCase() === 'a') {
        const nested = Array.from(child.children).find(isCardShape);
        if (nested !== undefined) return nested;
      }
    }
    return undefined;
  }

  function isCardShape(element: Element): element is SVGElement {
    return ['polygon', 'ellipse', 'rect', 'path'].includes(element.localName.toLowerCase());
  }

  function declarationFromEvent(event: MouseEvent): SourceLocation | undefined {
    if (!(event.target instanceof Element)) {
      return undefined;
    }
    const anchor = event.target.closest('a');
    if (anchor === null) {
      return undefined;
    }
    const href = anchor.getAttribute('href')
      ?? anchor.getAttribute('xlink:href')
      ?? anchor.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    if (href === null || !href.startsWith('insight://goto?')) {
      return undefined;
    }
    try {
      const url = new URL(href);
      const source = url.searchParams.get('source');
      const line = Number(url.searchParams.get('line'));
      const column = Number(url.searchParams.get('column'));
      if (source === null || !Number.isFinite(line) || !Number.isFinite(column)) {
        return undefined;
      }
      return { source, line, column };
    } catch {
      return undefined;
    }
  }

</script>

<div
  bind:this={previewPane}
  class:fit
  class:notice={notice !== undefined}
  class:allow-parent-scroll={allowParentScroll}
  class:transition-pending={transitionPending}
  class="preview-pane"
  data-diagram-transition={activeTransition === undefined ? undefined : `${activeTransition.kind}-${activeTransition.direction}`}
  style={`--diagram-width: ${diagramWidth}; --diagram-height: ${diagramHeight};`}
>
  {#if notice !== undefined}
    <DiagramNoticePanel {notice} />
  {:else if sanitizedSvg !== undefined}
    <div
      bind:this={svgHost}
      use:dragDiagramViewport={allowParentScroll ? previewPane : undefined}
      class:diagram-transition-incoming={activeTransition !== undefined}
      class="svg-host"
      style={incomingTransitionStyle}
    >{@html sanitizedSvg}</div>
    {#if outgoingSvg !== undefined}
      <div
        aria-hidden="true"
        class:diagram-transition-active={activeTransition !== undefined}
        class="diagram-transition-outgoing"
        style={outgoingTransitionStyle}
      >{@html outgoingSvg}</div>
    {/if}
  {/if}
  <DiagramQuickActions
    {previewPane}
    {svgHost}
    metadata={quickActionMetadata}
    {sequenceFlow}
    {findPathMode}
    renderToken={sanitizedSvg}
    {deploymentEnvironments}
    {deploymentEnvironment}
    {deploymentPickerOpen}
    {deploymentPickerAnchor}
    {versioningAvailable}
    {declarationNavigationAvailable}
    {diffPickerState}
    {diffPickerAnchor}
    {onSelectDeploymentEnvironment}
    {onCloseDeploymentPicker}
    {onSelectDiffRevision}
    {onCompareDiff}
    {onCloseDiffPicker}
    {onOpenDeclaration}
    onAction={onDiagramQuickAction}
  />
  {#if edgeFlowPicker !== undefined}
    <div class="edge-flow-picker" style={`left: ${edgeFlowPicker.left}px; top: ${edgeFlowPicker.top}px;`}>
      <FlowPicker
        flows={selectFlowDiagrams(flowDiagrams, edgeFlowPicker.flowIds)}
        {selectedFlowId}
        title="Flows using this connection"
        sourceNavigationAvailable={declarationNavigationAvailable}
        onSelect={(flowId) => { edgeFlowPicker = undefined; onSelectFlow(flowId); }}
        onOpenSource={(flowId) => { edgeFlowPicker = undefined; onOpenFlowSource(flowId); }}
        onClose={() => edgeFlowPicker = undefined}
      />
    </div>
  {/if}
  {#if infrastructureFlowPicker !== undefined}
    <div class="edge-flow-picker" style={`left: ${infrastructureFlowPicker.left}px; top: ${infrastructureFlowPicker.top}px;`}>
      <AffectedFlowsPicker
        impacts={infrastructureFlowPicker.impacts}
        sourceNavigationAvailable={declarationNavigationAvailable}
        onSelect={(flowId) => { infrastructureFlowPicker = undefined; onSelectFlow(flowId); }}
        onOpenSource={(flowId) => { infrastructureFlowPicker = undefined; onOpenFlowSource(flowId); }}
        onClose={() => infrastructureFlowPicker = undefined}
      />
    </div>
  {/if}
</div>

<style>
  .preview-pane {
    position: relative;
    display: grid;
    min-width: 0;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    background: var(--archinsight-preview-bg, #2e2e2e);
  }

  .preview-pane.notice {
    background: var(--archinsight-panel-bg, Canvas);
  }

  .preview-pane.allow-parent-scroll {
    overflow: hidden;
    overscroll-behavior: auto;
  }

  .preview-pane.allow-parent-scroll .svg-host {
    user-select: none;
  }

  .preview-pane.allow-parent-scroll:not(.fit) .svg-host {
    cursor: grab;
  }

  .svg-host:global(.diagram-dragging),
  .svg-host:global(.diagram-dragging) :global(*) {
    cursor: grabbing !important;
  }

  .svg-host {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    min-width: 100%;
    min-height: 100%;
    padding: 16px;
    box-sizing: border-box;
  }

  .svg-host :global(svg) {
    display: block;
    width: var(--diagram-width);
    min-width: 0;
    height: var(--diagram-height);
    min-height: 0;
    max-width: none;
    max-height: none;
  }

  .svg-host :global(a[href^="insight://goto"]),
  .svg-host :global(a[xlink\:href^="insight://goto"]) {
    cursor: pointer;
  }

  .svg-host :global(g[id^="insight_node_"]),
  .svg-host :global(g[id^="cluster_insight_cluster_"]) {
    cursor: pointer;
  }

  .svg-host :global(g.edge[class*="archinsight-flow-"]) { cursor: pointer; }
  .svg-host :global(g.archinsight-flow-impact) { cursor: help; }
  .svg-host :global(.archinsight-flow-dot) {
    fill: var(--archinsight-flow-accent, #f2cc60);
    stroke: var(--archinsight-preview-bg, #2e2e2e);
    stroke-width: 2px;
    filter: drop-shadow(0 0 5px var(--archinsight-flow-accent, #f2cc60));
    pointer-events: none;
  }
  .svg-host :global(.archinsight-flow-token-label) {
    fill: var(--archinsight-preview-bg, #2e2e2e);
    font-family: var(--archinsight-font-family, sans-serif);
    font-size: 8px;
    font-weight: 700;
    pointer-events: none;
  }
  .svg-host :global(g.archinsight-flow-participant > path:not(.archinsight-edge-hit-target)),
  .svg-host :global(g.archinsight-flow-participant > polygon) {
    filter:
      drop-shadow(0 0 2px var(--archinsight-flow-accent, #f2cc60))
      drop-shadow(0 0 6px color-mix(in srgb, var(--archinsight-flow-accent, #f2cc60) 62%, transparent));
  }
  .svg-host :global(g.archinsight-flow-step-active > path:not(.archinsight-edge-hit-target)),
  .svg-host :global(g.archinsight-flow-step-active > polygon) {
    filter:
      drop-shadow(0 0 3px var(--archinsight-flow-accent, #f2cc60))
      drop-shadow(0 0 9px color-mix(in srgb, var(--archinsight-flow-accent, #f2cc60) 78%, transparent));
  }
  .svg-host :global(.archinsight-flow-step-label) {
    pointer-events: none;
  }
  .svg-host :global(.archinsight-flow-step-label-background) {
    overflow: visible;
  }
  .svg-host :global(.archinsight-flow-step-label-glass) {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    border: 1px solid color-mix(in srgb, var(--archinsight-flow-accent, #f2cc60) 72%, transparent);
    border-radius: 4px;
    background: color-mix(in srgb, var(--archinsight-preview-bg, #2e2e2e) 68%, transparent);
    box-shadow: 0 3px 12px rgb(0 0 0 / 18%);
    -webkit-backdrop-filter: blur(5px) saturate(.78);
    backdrop-filter: blur(5px) saturate(.78);
  }
  .svg-host :global(.archinsight-flow-step-label-text) {
    fill: var(--archinsight-foreground, #eeeeee);
    font-family: var(--archinsight-font-family, sans-serif);
    font-size: 9px;
  }
  .svg-host :global(.archinsight-flow-step-label-title) {
    fill: var(--archinsight-flow-accent, #f2cc60);
    font-size: 10px;
    font-weight: 700;
  }

  .edge-flow-picker {
    position: absolute;
    z-index: 100;
    transform: translate(-16px, 10px);
  }

  .svg-host :global(.archinsight-drillable-card) {
    filter:
      drop-shadow(3px 3px 0 color-mix(in srgb, var(--archinsight-panel-fg, #d8d8d8) 22%, var(--archinsight-preview-bg, #2e2e2e)))
      drop-shadow(3px 3px 0 color-mix(in srgb, var(--archinsight-panel-fg, #d8d8d8) 16%, var(--archinsight-preview-bg, #2e2e2e)));
  }

  .svg-host :global(g.archinsight-path-compatible) {
    cursor: crosshair;
  }

  .svg-host :global(g.archinsight-path-incompatible) {
    cursor: not-allowed;
  }

  .svg-host :global(g.archinsight-node-selected polygon),
  .svg-host :global(g.archinsight-node-selected ellipse),
  .svg-host :global(g.archinsight-node-selected path) {
    filter:
      drop-shadow(0 0 1px var(--color-primary, #36d074))
      drop-shadow(0 0 3px color-mix(in srgb, var(--color-primary, #36d074) 85%, transparent))
      drop-shadow(0 0 7px color-mix(in srgb, var(--color-primary, #36d074) 55%, transparent));
  }

  .svg-host :global(g.archinsight-path-source > polygon),
  .svg-host :global(g.archinsight-path-source > ellipse),
  .svg-host :global(g.archinsight-path-source > path) {
    stroke: #ff9800 !important;
    stroke-width: 4px !important;
  }

  .svg-host :global(g.archinsight-path-target > polygon),
  .svg-host :global(g.archinsight-path-target > ellipse),
  .svg-host :global(g.archinsight-path-target > path) {
    stroke: #ab47bc !important;
    stroke-width: 4px !important;
  }

  .preview-pane.fit {
    overflow: hidden;
  }

  .preview-pane.fit .svg-host {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    padding: 0;
  }

  .preview-pane.fit .svg-host :global(svg) {
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
  }

  .diagram-transition-outgoing {
    position: absolute;
    z-index: 2;
    overflow: visible;
    transform-origin: var(--diagram-transition-origin-x, 50%) var(--diagram-transition-origin-y, 50%);
    --diagram-transition-easing: cubic-bezier(.25, .1, .25, 1);
    pointer-events: none;
  }

  .diagram-transition-outgoing :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
  }

  .diagram-transition-incoming {
    transform-origin: var(--diagram-transition-origin-x, 50%) var(--diagram-transition-origin-y, 50%);
    --diagram-transition-easing: cubic-bezier(.25, .1, .25, 1);
  }

  .transition-pending > .svg-host {
    opacity: 0;
  }

  [data-diagram-transition="level-forward"] > .diagram-transition-outgoing {
    animation: diagram-level-forward-out var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="level-forward"] > .diagram-transition-incoming {
    animation: diagram-level-forward-in var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="level-backward"] > .diagram-transition-outgoing {
    animation: diagram-level-backward-out var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="level-backward"] > .diagram-transition-incoming {
    animation: diagram-level-backward-in var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="drill-forward"] > .diagram-transition-outgoing {
    animation: diagram-drill-forward-out var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="drill-forward"] > .diagram-transition-incoming {
    animation: diagram-drill-forward-in var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="drill-backward"] > .diagram-transition-outgoing {
    animation: diagram-drill-backward-out var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="drill-backward"] > .diagram-transition-incoming {
    animation: diagram-drill-backward-in var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition^="isolate-"] > .diagram-transition-outgoing {
    animation: diagram-focus-out var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="isolate-forward"] > .diagram-transition-incoming {
    animation: diagram-focus-in var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="isolate-backward"] > .diagram-transition-incoming {
    animation: diagram-focus-back-in var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition^="path-"] > .diagram-transition-outgoing {
    animation: diagram-analysis-out var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition^="path-"] > .diagram-transition-incoming {
    animation: diagram-analysis-in var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition^="deployment-"] > .diagram-transition-outgoing {
    animation: diagram-projection-out var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="deployment-forward"] > .diagram-transition-incoming {
    animation: diagram-projection-in var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  [data-diagram-transition="deployment-backward"] > .diagram-transition-incoming {
    animation: diagram-projection-back-in var(--diagram-transition-duration) var(--diagram-transition-easing) both;
  }

  @keyframes diagram-level-forward-out {
    from { opacity: 1; transform: scale(1); }
    to { opacity: 0; transform: scale(1.08); }
  }

  @keyframes diagram-level-forward-in {
    from { opacity: 0; transform: scale(.97); }
    to { opacity: 1; transform: scale(1); }
  }

  @keyframes diagram-level-backward-out {
    from { opacity: 1; transform: scale(1); }
    to { opacity: 0; transform: scale(.95); }
  }

  @keyframes diagram-level-backward-in {
    from { opacity: 0; transform: scale(1.08); }
    to { opacity: 1; transform: scale(1); }
  }

  @keyframes diagram-drill-forward-out {
    from { opacity: 1; transform: scale(1); }
    to { opacity: 0; transform: scale(2.35); }
  }

  @keyframes diagram-drill-forward-in {
    from { opacity: 0; transform: scale(.72); }
    to { opacity: 1; transform: scale(1); }
  }

  @keyframes diagram-drill-backward-out {
    from { opacity: 1; transform: scale(1); }
    to { opacity: 0; transform: scale(.72); }
  }

  @keyframes diagram-drill-backward-in {
    from { opacity: 0; transform: scale(2.35); }
    to { opacity: 1; transform: scale(1); }
  }

  @keyframes diagram-focus-out {
    from { opacity: 1; transform: scale(1); }
    to { opacity: 0; transform: scale(.985); }
  }

  @keyframes diagram-focus-in {
    from { opacity: 0; transform: translate(var(--diagram-transition-shift-x), var(--diagram-transition-shift-y)) scale(.98); }
    to { opacity: 1; transform: translate(0, 0) scale(1); }
  }

  @keyframes diagram-focus-back-in {
    from { opacity: 0; transform: translate(var(--diagram-transition-shift-x), var(--diagram-transition-shift-y)) scale(1.02); }
    to { opacity: 1; transform: translate(0, 0) scale(1); }
  }

  @keyframes diagram-analysis-out {
    from { opacity: 1; }
    to { opacity: 0; }
  }

  @keyframes diagram-analysis-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes diagram-projection-out {
    from { opacity: 1; transform: scale(1); }
    to { opacity: 0; transform: scale(.94); }
  }

  @keyframes diagram-projection-in {
    from { opacity: 0; transform: translate(var(--diagram-transition-shift-x), var(--diagram-transition-shift-y)) scale(.88); }
    to { opacity: 1; transform: translate(0, 0) scale(1); }
  }

  @keyframes diagram-projection-back-in {
    from { opacity: 0; transform: translate(var(--diagram-transition-shift-x), var(--diagram-transition-shift-y)) scale(1.08); }
    to { opacity: 1; transform: translate(0, 0) scale(1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .diagram-transition-outgoing,
    .diagram-transition-incoming {
      animation-duration: 1ms !important;
    }
  }
</style>
