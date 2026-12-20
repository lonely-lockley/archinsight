<script lang="ts">
  import { afterUpdate, onDestroy, onMount, tick } from 'svelte';
  import { WheelGestures, type WheelEventState } from 'wheel-gestures';
  import {
    canonicalDiagramElementId,
    diagramElementMetadata,
    parseRenderIdentity,
    type DiagramQuickActionMetadata
  } from '@insight/language';
  import DiagramQuickActions from './DiagramQuickActions.svelte';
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

  export let svg: string | undefined;
  export let notice: DiagramNotice | undefined = undefined;
  export let scale = 1;
  export let fit = false;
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
  const wheelClassifier = createDiagramWheelClassifier();

  $: diagramWidth = naturalWidth > 0 ? `${naturalWidth * Math.max(scale, 0.01)}px` : 'auto';
  $: diagramHeight = naturalHeight > 0 ? `${naturalHeight * Math.max(scale, 0.01)}px` : 'auto';
  $: sanitizedSvg = sanitizeSvg(svg);
  $: {
    if (sanitizedSvg !== lastSvgViewportToken) {
      lastSvgViewportToken = sanitizedSvg;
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
    syncDiagramNodeState();
    void tick().then(reportVisibleScale);
  });

  onDestroy(() => {
    destroyed = true;
    clearWheelFlush();
    releaseWheelListener?.();
    releaseWheelObservation?.();
    resizeObserver?.disconnect();
    clickHandlerHost?.removeEventListener('click', handleSvgClick);
    clickHandlerHost?.removeEventListener('pointerdown', handleSvgPointerDown);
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
      modifierZoom: state.event.ctrlKey === true || state.event.metaKey === true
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
    await tick();
    if (generation !== svgViewportGeneration) return;
    reportVisibleScale();
    await tick();
    if (generation !== svgViewportGeneration || previewPane?.isConnected !== true || svgHost?.isConnected !== true) return;
    const maxScrollLeft = Math.max(0, svgHost.scrollWidth - previewPane.clientWidth);
    const maxScrollTop = Math.max(0, svgHost.scrollHeight - previewPane.clientHeight);
    previewPane.scrollLeft = Math.min(previousScrollLeft, maxScrollLeft);
    previewPane.scrollTop = Math.min(previousScrollTop, maxScrollTop);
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
    if (diagramEdgeFromEvent(event)) {
      event.preventDefault();
      event.stopPropagation();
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
    for (const group of svgHost.querySelectorAll<SVGGElement>('g[id]')) {
      group.classList.remove(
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
  class="preview-pane"
  style={`--diagram-width: ${diagramWidth}; --diagram-height: ${diagramHeight};`}
>
  {#if notice !== undefined}
    <DiagramNoticePanel {notice} />
  {:else if sanitizedSvg !== undefined}
    <div bind:this={svgHost} class="svg-host">{@html sanitizedSvg}</div>
  {/if}
  <DiagramQuickActions
    {previewPane}
    {svgHost}
    metadata={quickActionMetadata}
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
    onAction={onDiagramQuickAction}
  />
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

  .svg-host {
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
</style>
