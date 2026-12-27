<script lang="ts">
  import { onDestroy } from 'svelte';
  import {
    renderGraphvizArtifactWithIconIds,
    bundledFlowSequenceDiagrams,
    type BuiltinDiagramView,
    type RenderGraph,
  } from '@insight/language/diagram-viewer-runtime';
  import DiagramActions from './DiagramActions.svelte';
  import EmbedDiagramDialog from './EmbedDiagramDialog.svelte';
  import FindPathActions from './FindPathActions.svelte';
  import DiagramToolbar from './DiagramToolbar.svelte';
  import SvgPreviewPanel from './SvgPreviewPanel.svelte';
  import WorkspaceTheme from './WorkspaceTheme.svelte';
  import { deploymentEnvironmentNotice, emptyDiagramNotice, emptyProjectionNotice } from './diagram-notice.js';
  import {
    createDiagramViewerController,
    type DiagramViewerController,
    type DiagramViewerOutcome,
    type DiagramViewerSnapshot,
  } from './diagram-viewer-controller.js';
  import {
    diagramModeTransition,
    diagramResultTransition,
    diagramTransitionSnapshot,
    type DiagramTransition,
    type DiagramTransitionRequest,
  } from './diagram-transitions.js';
  import { idleFlowPlayback, updateFlowPlayback, type FlowPlaybackState } from './flow-playback-model.js';
  import type { FlowPlaybackController, FlowPlaybackSnapshot } from './flow-playback.js';
  import { hydrateHtmlDiagramModel } from './html-diagram-model.js';
  import { inlineBundledGraphvizIcons } from './html-icon-inliner.js';
  import type { HtmlDiagramBundlePayload } from './html-viewer-payload.js';
  import { sanitizeSvg } from './svg-sanitizer.js';
  import type { DiagramQuickActionAnchor, DiagramQuickActionId } from './diagram-quick-actions.js';
  import type { DiagramMode } from './workspace-types.js';

  export let payload: HtmlDiagramBundlePayload;
  export let renderDot: (dot: string) => Promise<string>;

  const embedded = typeof window !== 'undefined' && window.self !== window.top;
  const hydratedModel = payload.model === undefined ? undefined : hydrateHtmlDiagramModel(payload.model);
  const flowDiagrams = hydratedModel === undefined
    ? payload.flows : bundledFlowSequenceDiagrams(hydratedModel.result, payload.iconIdsByElement);
  let controller: DiagramViewerController | undefined;
  let controllerSnapshot: DiagramViewerSnapshot | undefined;
  let releaseController: (() => void) | undefined;
  let transitionSequence = 0;
  let transitionRequest: DiagramTransitionRequest | undefined;
  let deploymentPickerOpen = false;
  let deploymentPickerAnchor: DiagramQuickActionAnchor | undefined;
  let pendingDeploymentElementId: string | undefined;
  let diagramScale = 1;
  let visibleScale = 1;
  let diagramFit = true;
  let embedDialog: EmbedDiagramDialog;
  let flowPlayback: FlowPlaybackState = payload.diagram.activeFlowId === undefined
    ? idleFlowPlayback
    : updateFlowPlayback(idleFlowPlayback, { type: 'select', flowId: payload.diagram.activeFlowId });
  let flowPlaybackController: FlowPlaybackController | undefined;
  let sequenceFlow = payload.diagram.kind === 'flow-sequence'
    ? payload.flows.find(({ id }) => id === payload.diagram.activeFlowId)
    : undefined;
  let sequenceSvg = sequenceFlow === undefined ? undefined : payload.diagram.svg;

  if (hydratedModel !== undefined && payload.diagram.kind === 'graph') {
    const activeView = typeof hydratedModel.scope.view === 'string'
      ? hydratedModel.scope.view as BuiltinDiagramView
      : undefined;
    controller = createDiagramViewerController({
      result: hydratedModel.result,
      initial: {
        svg: payload.diagram.svg,
        scope: hydratedModel.scope,
        ...(activeView === undefined ? {} : { view: activeView }),
      },
      renderGraph: renderModelGraph,
      declarationNavigation: false,
      versioning: false,
    });
    releaseController = controller.subscribe((snapshot) => controllerSnapshot = snapshot);
  }

  onDestroy(() => {
    releaseController?.();
    flowPlaybackController?.close();
  });

  $: frame = controllerSnapshot?.frame;
  $: displayedSvg = sequenceFlow === undefined ? (frame === undefined ? payload.diagram.svg : frame.svg ?? undefined) : sequenceSvg;
  $: diagramMode = modeForView(frame?.view ?? hydratedModel?.scope.view);
  $: deploymentEnvironment = frame?.scope.environment;
  $: notice = sequenceFlow === undefined && frame?.svg === null
    ? frame.view === undefined ? emptyProjectionNotice()
      : frame.view === 'deployment-container' && frame.graph === undefined ? deploymentEnvironmentNotice()
        : emptyDiagramNotice(diagramMode, false, deploymentEnvironment)
    : undefined;
  $: deploymentEnvironments = controller?.environmentsForView('deployment-container') ?? [];
  $: findPathMode = controllerSnapshot?.findPathMode ?? { status: 'idle' } as const;
  $: isolateMode = controllerSnapshot?.isolateMode ?? { status: 'idle' } as const;
  $: deploymentMode = controllerSnapshot?.deploymentMode ?? { status: 'idle' } as const;
  $: quickActionMetadata = controller?.quickActionMetadata() ?? {};
  $: playbackFlow = flowDiagrams.find(({ id }) => id === flowPlayback.flowId);

  function requestTransition(transition: DiagramTransition | undefined): void {
    if (transition !== undefined) transitionRequest = { id: ++transitionSequence, transition, expiresAt: Date.now() + 15_000 };
  }

  async function selectDiagramMode(mode: DiagramMode): Promise<void> {
    const view = mode === 'default' ? 'no-filter' : mode;
    if (view === 'deployment-container' && deploymentEnvironments.length > 1) {
      deploymentPickerAnchor = undefined;
      deploymentPickerOpen = true;
      return;
    }
    requestTransition(diagramModeTransition(diagramMode, mode));
    await controller?.selectView(view, view === 'deployment-container' ? deploymentEnvironments[0]?.id : undefined);
  }

  async function selectDeploymentEnvironment(environment: string): Promise<void> {
    deploymentPickerOpen = false;
    const pending = pendingDeploymentElementId;
    pendingDeploymentElementId = undefined;
    deploymentPickerAnchor = undefined;
    if (pending !== undefined) {
      await controller?.execute('show-deployment', pending, environment);
      return;
    }
    requestTransition(diagramModeTransition(diagramMode, 'deployment-container'));
    await controller?.selectView('deployment-container', environment);
  }

  function closeDeploymentPicker(): void {
    deploymentPickerOpen = false;
    pendingDeploymentElementId = undefined;
    deploymentPickerAnchor = undefined;
  }

  async function executeQuickAction(
    action: DiagramQuickActionId,
    elementId: string,
    anchor?: DiagramQuickActionAnchor,
  ): Promise<void> {
    if (action === 'drill-down') requestTransition({ kind: 'drill', direction: 'forward', anchorIds: [elementId] });
    if (action === 'isolate') requestTransition({ kind: 'isolate', direction: 'forward', anchorIds: [elementId] });
    if (action === 'show-deployment') requestTransition({ kind: 'deployment', direction: 'forward', anchorIds: [elementId] });
    const result = await controller?.execute(action, elementId);
    handleOutcome(result, anchor);
  }

  function handleOutcome(result: DiagramViewerOutcome | undefined, anchor?: DiagramQuickActionAnchor): void {
    if (result?.kind !== 'choose-environment') return;
    pendingDeploymentElementId = result.elementId;
    deploymentPickerAnchor = anchor;
    deploymentPickerOpen = true;
  }

  async function selectPathTarget(elementId: string): Promise<void> {
    if (findPathMode.status === 'selecting-target') {
      requestTransition({ kind: 'path', direction: 'forward', anchorIds: [findPathMode.sourceId, elementId] });
    }
    await controller?.selectPathTarget(elementId);
  }

  function backQuickAction(): void {
    requestTransition(diagramResultTransition(
      diagramTransitionSnapshot(diagramMode, findPathMode, isolateMode, deploymentMode).result,
      'backward',
    ));
    controller?.back();
  }

  function closeQuickActions(): void {
    requestTransition(diagramResultTransition(
      diagramTransitionSnapshot(diagramMode, findPathMode, isolateMode, deploymentMode).result,
      'backward',
    ));
    controller?.close();
  }

  async function reverseFindPath(): Promise<void> {
    if (findPathMode.status === 'showing-path') {
      requestTransition({ kind: 'path', direction: 'forward', anchorIds: [findPathMode.targetId, findPathMode.sourceId] });
    }
    await controller?.reversePath();
  }

  function selectFlow(flowId: string | undefined): void {
    flowPlayback = updateFlowPlayback(flowPlayback, { type: 'select', flowId });
  }

  function updateFlowPlaybackController(next: FlowPlaybackController | undefined): void {
    flowPlaybackController = next;
    updateFlowPlaybackStatus(next?.snapshot());
  }

  function updateFlowPlaybackStatus(snapshot: FlowPlaybackSnapshot | undefined): void {
    if (snapshot !== undefined && flowPlayback.flowId !== undefined) {
      flowPlayback = updateFlowPlayback(flowPlayback, { type: 'status', status: snapshot.status });
    }
  }

  function closeFlowPlayback(): void {
    flowPlaybackController?.close();
    flowPlaybackController = undefined;
    flowPlayback = updateFlowPlayback(flowPlayback, { type: 'close' });
  }

  function closeFlowPlaybackStack(): void {
    closeFlowPlayback();
    closeQuickActions();
  }

  function zoom(step: number): void {
    const base = Number.isFinite(visibleScale) ? visibleScale : diagramScale;
    diagramScale = Math.max(0.25, Math.min(3, base + step));
    diagramFit = false;
  }

  async function renderModelGraph(graph: RenderGraph): Promise<string | null> {
    if (hydratedModel === undefined) throw new Error('The exported diagram has no linked model');
    const artifact = renderGraphvizArtifactWithIconIds(
      hydratedModel.result,
      graph,
      payload.theme,
      payload.iconIdsByElement,
    );
    if (artifact.empty) return null;
    const withoutTitles = (await renderDot(artifact.dot)).replace(/<title>[\s\S]*?<\/title>/g, '');
    const withIcons = inlineBundledGraphvizIcons(withoutTitles, artifact.icons, payload.iconAssets);
    const safe = sanitizeSvg(withIcons);
    if (safe === undefined) throw new Error('The rendered diagram is unsafe');
    return safe;
  }

  function modeForView(view: unknown): DiagramMode {
    return view === 'no-filter' ? 'default' : typeof view === 'string' ? view as DiagramMode : 'c1';
  }
</script>

<WorkspaceTheme theme={payload.theme}>
<section class="html-diagram-viewer">
  <DiagramToolbar
    {diagramMode}
    queryEditingAvailable={false}
    diagramControlsDisabled={sequenceFlow !== undefined || controller === undefined}
    {deploymentEnvironments}
    {deploymentEnvironment}
    deploymentPickerOpen={deploymentPickerOpen && deploymentPickerAnchor === undefined}
    onSelectDiagramMode={(mode) => void selectDiagramMode(mode)}
    onSelectDeploymentEnvironment={(environment) => void selectDeploymentEnvironment(environment)}
    onCloseDeploymentPicker={closeDeploymentPicker}
  >
    <svelte:fragment slot="leading-actions">
      {#if sequenceFlow !== undefined}
        <button aria-label="Back to architecture" class="sequence-back-action" title="Back to architecture" type="button" on:click={() => { sequenceFlow = undefined; sequenceSvg = undefined; }}>
          <span class="codicon codicon-arrow-left" aria-hidden="true"></span>
        </button>
      {/if}
    </svelte:fragment>
    <DiagramActions
      slot="diagram-actions"
      onZoomIn={() => zoom(0.06)}
      onZoomOut={() => zoom(-0.06)}
      onFitDiagram={() => diagramFit = true}
      onActualSize={() => { diagramScale = 1; diagramFit = false; }}
      onEmbedDiagram={() => embedDialog.open()}
    />
    <FindPathActions
      slot="mode-actions"
      mode={findPathMode}
      {isolateMode}
      {deploymentMode}
      flow={playbackFlow}
      flowPlaybackState={flowPlayback}
      onCancel={() => controller?.cancelFindPath()}
      onBackQuickAction={backQuickAction}
      onCloseQuickActions={closeQuickActions}
      onReverse={() => void reverseFindPath()}
      onPreviousFlowStep={() => updateFlowPlaybackStatus(flowPlaybackController?.previous())}
      onToggleFlowPlayback={() => updateFlowPlaybackStatus(flowPlaybackController?.toggle())}
      onNextFlowStep={() => updateFlowPlaybackStatus(flowPlaybackController?.next())}
      onBackFlowPlayback={closeFlowPlayback}
      onCloseFlowPlayback={closeFlowPlaybackStack}
    />
  </DiagramToolbar>
  <SvgPreviewPanel
    svg={displayedSvg}
    {notice}
    diagramIdentity={sequenceFlow?.id ?? `${diagramMode}:${deploymentEnvironment ?? ''}`}
    {diagramMode}
    {transitionRequest}
    scale={diagramScale}
    fit={diagramFit}
    allowParentScroll={embedded}
    onVisibleScaleChange={(scale) => visibleScale = scale}
    onScaleChange={(scale) => { diagramScale = scale; diagramFit = false; }}
    {quickActionMetadata}
    {findPathMode}
    {isolateMode}
    {deploymentMode}
    {deploymentEnvironments}
    {deploymentEnvironment}
    {deploymentPickerOpen}
    {deploymentPickerAnchor}
    declarationNavigationAvailable={false}
    onSelectDeploymentEnvironment={(environment) => void selectDeploymentEnvironment(environment)}
    onCloseDeploymentPicker={closeDeploymentPicker}
    onDiagramQuickAction={(action, elementId, anchor) => void executeQuickAction(action, elementId, anchor)}
    onSelectPathTarget={(elementId) => void selectPathTarget(elementId)}
    {flowDiagrams}
    selectedFlowId={flowPlayback.flowId}
    {sequenceFlow}
    onSelectFlow={selectFlow}
    onFlowPlaybackControllerChange={updateFlowPlaybackController}
  />
  <EmbedDiagramDialog bind:this={embedDialog} />
</section>
</WorkspaceTheme>

<style>
  :global(html), :global(body), :global(#archinsight-viewer) { width: 100%; height: 100%; margin: 0; overflow: hidden; }
  :global(body) { font-family: "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", -apple-system, BlinkMacSystemFont, sans-serif; }
  :global(*) { box-sizing: border-box; }
  :global(button) { font: inherit; }
  .html-diagram-viewer { display: grid; grid-template-rows: auto minmax(0, 1fr); width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden; }
  .sequence-back-action { display: grid; place-items: center; width: 26px; height: 26px; flex: 0 0 26px; padding: 0; border: 0; border-radius: 4px; background: var(--archinsight-control-bg, #2a2a2a); color: var(--archinsight-foreground, #eeeeee); font-size: 16px; }
  .sequence-back-action:hover, .sequence-back-action:focus-visible { background: var(--archinsight-control-hover-bg, #343434); }
</style>
