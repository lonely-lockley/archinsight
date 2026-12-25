<script lang="ts">
  import { onDestroy } from 'svelte';
  import DiagramActions from './DiagramActions.svelte';
  import EditorPanel from './EditorPanel.svelte';
  import EditorViewActions from './EditorViewActions.svelte';
  import FindPathActions from './FindPathActions.svelte';
  import QueryEditorPanel from './QueryEditorPanel.svelte';
  import RefreshActions from './RefreshActions.svelte';
  import type { EmptyWorkspaceAction, EmptyWorkspaceStrategy } from './empty-workspace-strategy';
  import type { DiagramMode, DisplayedDiagramArtifact, EditorViewMode, MessageView, SourceLocation } from './workspace-types';
  import type { DiagramQuickActionMetadata, FlowInfrastructureImpactMetadata, FlowSequenceDiagram, QueryParameterValue, QueryTableResult } from '@insight/language';
  import type { DiagramNotice } from '@archinsight/contracts';
  import type { DeploymentMode, DiagramQuickActionAnchor, DiagramQuickActionId, FindPathMode, IsolateMode } from './diagram-quick-actions';
  import type { DiagramDiffMode, DiagramDiffPickerState } from './versioned-diagram-diff';
  import {
    diagramModeTransition,
    diagramResultTransition,
    diagramTransitionSnapshot,
    type DiagramTransition,
    type DiagramTransitionRequest
  } from './diagram-transitions';
  import { idleFlowPlayback, updateFlowPlayback, type FlowPlaybackState } from './flow-playback-model';
  import type { FlowPlaybackController, FlowPlaybackSnapshot } from './flow-playback';

  type FlowSequenceTabState = {
    readonly flow: FlowSequenceDiagram;
    readonly fileName: string;
    readonly generation: number;
    readonly svg?: string;
  };

  export let active = false;
  export let svg: string | undefined;
  export let diagramNotice: DiagramNotice | undefined = undefined;
  export let queryResult: QueryTableResult | undefined = undefined;
  export let resultLoading = false;
  export let diagramIdentity = 'diagram';
  export let activeSourceIdentity: string | undefined = undefined;
  export let diagramMode: DiagramMode;
  export let query: string;
  export let queryParameters: Readonly<Record<string, QueryParameterValue>> | undefined = undefined;
  export let queryVisible = false;
  export let queryDocument = false;
  export let projectQueries: readonly { readonly name: string; readonly paths: readonly string[]; readonly view?: string }[] = [];
  export let selectedQuery: string | undefined = undefined;
  export let onSelectProjectQuery: (name: string) => void = () => {};
  export let onOpenQueryFile: ((path: string) => void) | undefined = undefined;
  export let queryPanelHeight = 118;
  export let deploymentEnvironments: readonly { readonly id: string; readonly name?: string }[] = [];
  export let deploymentEnvironment: string | undefined = undefined;
  export let deploymentPickerOpen = false;
  export let deploymentPickerAnchor: DiagramQuickActionAnchor | undefined = undefined;
  export let versioningAvailable = false;
  export let declarationNavigationAvailable = true;
  export let codeViewAvailable = true;
  export let queryEditingAvailable = true;
  export let diffPickerState: DiagramDiffPickerState = { status: 'closed' };
  export let diffPickerAnchor: DiagramQuickActionAnchor | undefined = undefined;
  export let viewMode: EditorViewMode = 'split';
  export let diagramScale = 1;
  export let diagramFit = false;
  export let editorSplitRatio = 50;
  export let messages: MessageView[] = [];
  export let messagesVisible = false;
  export let showMessagesPanel = true;
  export let workAreaStyle = '';
  export let editorHost: HTMLDivElement;
  export let messagesPanel: HTMLElement;
  export let refreshDisabled = false;
  export let emptyStrategy: EmptyWorkspaceStrategy | undefined = undefined;
  export let quickActionMetadata: DiagramQuickActionMetadata = {};
  export let findPathMode: FindPathMode = { status: 'idle' };
  export let isolateMode: IsolateMode = { status: 'idle' };
  export let deploymentMode: DeploymentMode = { status: 'idle' };
  export let diffMode: DiagramDiffMode = { status: 'idle' };
  export let activeTabOwnsQuickActionMode = true;
  export let flowDiagrams: readonly FlowSequenceDiagram[] = [];
  export let infrastructureFlowImpacts: FlowInfrastructureImpactMetadata = {};
  export let onDisplayedDiagramArtifactChange: (artifact: DisplayedDiagramArtifact | undefined) => void = () => {};

  export let onSelectDiagramMode: (mode: DiagramMode) => void;
  export let onSelectDeploymentEnvironment: (environment: string) => void = () => {};
  export let onCloseDeploymentPicker: () => void = () => {};
  export let onSelectDiffRevision: (side: 'before' | 'after', revision: string) => void = () => {};
  export let onCompareDiff: () => void = () => {};
  export let onCloseDiffPicker: () => void = () => {};
  export let onCancelDiff: () => void = () => {};
  export let onToggleQuery: () => void;
  export let onQueryChange: (query: string) => void;
  export let onQueryParameterChange: (name: string, value: QueryParameterValue | undefined) => void = () => {};
  export let onQueryPanelHeightChange: (height: number) => void;
  export let onZoomIn: () => void;
  export let onZoomOut: () => void;
  export let onFitDiagram: () => void;
  export let onActualSize: () => void;
  export let onSelectViewMode: (mode: EditorViewMode) => void;
  export let onRefresh: () => void;
  export let onEditorSplitRatioChange: (ratio: number) => void;
  export let onDiagramVisibleScaleChange: (scale: number) => void;
  export let onDiagramScaleChange: (scale: number) => void = () => {};
  export let onOpenDeclaration: (declaration: SourceLocation) => void;
  export let onBeginMessagesResize: (event: PointerEvent) => void;
  export let onEmptyAction: (action: EmptyWorkspaceAction) => void = () => {};
  export let onCancelResult: (() => void) | undefined = undefined;
  export let onDiagramQuickAction: (action: DiagramQuickActionId, elementId: string, anchor?: DiagramQuickActionAnchor) => void = () => {};
  export let onSelectPathTarget: (elementId: string) => void = () => {};
  export let onCancelFindPath: () => void = () => {};
  export let onBackQuickAction: () => void = () => {};
  export let onCloseQuickActions: () => void = () => {};
  export let onReverseFindPath: () => void = () => {};

  let transitionSequence = 0;
  let transitionRequest: DiagramTransitionRequest | undefined;
  let pendingDeploymentAnchorId: string | undefined;
  let flowPlayback: FlowPlaybackState = idleFlowPlayback;
  let flowPlaybackController: FlowPlaybackController | undefined;
  let sequenceTabs = new Map<string, FlowSequenceTabState>();
  let sequenceGeneration = 0;
  let observedSourceIdentity: string | undefined;
  let autoSequenceHandled = false;

  onDestroy(() => onDisplayedDiagramArtifactChange(undefined));

  $: sequenceTab = sequenceTabs.get(diagramIdentity);
  $: sequenceFlow = sequenceTab?.flow;
  $: sequenceSvg = sequenceTab?.svg;
  $: displayedSvg = sequenceFlow === undefined ? svg : sequenceSvg;
  $: displayedNotice = sequenceFlow === undefined ? diagramNotice : undefined;
  $: displayedQueryResult = sequenceFlow === undefined ? queryResult : undefined;
  $: onDisplayedDiagramArtifactChange(sequenceTab === undefined
    ? undefined
    : { fileName: sequenceTab.fileName, svg: sequenceTab.svg, sequenceFlow: sequenceTab.flow });
  $: playbackFlow = flowDiagrams.find(({ id }) => id === flowPlayback.flowId);
  $: {
    const availableFlowIds = new Set(flowDiagrams.map(({ id }) => id));
    if (flowPlayback.flowId !== undefined && !availableFlowIds.has(flowPlayback.flowId)) flowPlayback = updateFlowPlayback(flowPlayback, { type: 'close' });
    const availableSequenceTabs = new Map([...sequenceTabs].filter(([, state]) => availableFlowIds.has(state.flow.id)));
    if (availableSequenceTabs.size !== sequenceTabs.size) sequenceTabs = availableSequenceTabs;
  }
  $: if (activeSourceIdentity !== observedSourceIdentity) {
    observedSourceIdentity = activeSourceIdentity;
    autoSequenceHandled = false;
  }
  $: if (!autoSequenceHandled && activeSourceIdentity !== undefined) {
    const authoredFlow = flowDiagrams.find(({ sourceIdentity }) => sourceIdentity === activeSourceIdentity);
    if (authoredFlow !== undefined) {
      autoSequenceHandled = true;
      if (sequenceFlow === undefined) void openFlowSequence(authoredFlow.id);
    }
  }

  function requestTransition(transition: DiagramTransition | undefined): void {
    if (transition === undefined) return;
    transitionRequest = { id: ++transitionSequence, transition, expiresAt: Date.now() + 15_000 };
  }

  function selectDiagramMode(mode: DiagramMode): void {
    if (flowPlayback.flowId !== undefined) closeFlowPlayback();
    if (activeTabOwnsQuickActionMode) {
      const hasResult = findPathMode.status === 'showing-path'
        || isolateMode.status !== 'idle'
        || deploymentMode.status === 'showing-deployment';
      if (hasResult) onCloseQuickActions();
      else if (findPathMode.status !== 'idle') onCancelFindPath();
    }
    requestTransition(diagramModeTransition(diagramMode, mode));
    onSelectDiagramMode(mode);
  }

  function executeDiagramQuickAction(
    action: DiagramQuickActionId,
    elementId: string,
    anchor: DiagramQuickActionAnchor | undefined = undefined
  ): void {
    if (action === 'drill-down') {
      requestTransition({ kind: 'drill', direction: 'forward', anchorIds: [elementId] });
    } else if (action === 'isolate') {
      requestTransition({ kind: 'isolate', direction: 'forward', anchorIds: [elementId] });
    } else if (action === 'show-deployment') {
      pendingDeploymentAnchorId = elementId;
      if (deploymentEnvironments.length <= 1) {
        requestTransition({ kind: 'deployment', direction: 'forward', anchorIds: [elementId] });
      }
    }
    onDiagramQuickAction(action, elementId, anchor);
  }

  function selectDeploymentEnvironment(environment: string): void {
    if (pendingDeploymentAnchorId !== undefined) {
      requestTransition({ kind: 'deployment', direction: 'forward', anchorIds: [pendingDeploymentAnchorId] });
      pendingDeploymentAnchorId = undefined;
    }
    onSelectDeploymentEnvironment(environment);
  }

  function closeDeploymentPicker(): void {
    pendingDeploymentAnchorId = undefined;
    transitionRequest = undefined;
    onCloseDeploymentPicker();
  }

  function selectPathTarget(elementId: string): void {
    if (findPathMode.status === 'selecting-target' || findPathMode.status === 'resolving-path') {
      requestTransition({ kind: 'path', direction: 'forward', anchorIds: [findPathMode.sourceId, elementId] });
    }
    onSelectPathTarget(elementId);
  }

  function backQuickAction(): void {
    const snapshot = diagramTransitionSnapshot(diagramMode, findPathMode, isolateMode, deploymentMode);
    requestTransition(diagramResultTransition(snapshot.result, 'backward'));
    onBackQuickAction();
  }

  function closeQuickActions(): void {
    const snapshot = diagramTransitionSnapshot(diagramMode, findPathMode, isolateMode, deploymentMode);
    requestTransition(diagramResultTransition(snapshot.result, 'backward'));
    onCloseQuickActions();
  }

  function reverseFindPath(): void {
    if (findPathMode.status === 'showing-path') {
      requestTransition({ kind: 'path', direction: 'forward', anchorIds: [findPathMode.targetId, findPathMode.sourceId] });
    }
    onReverseFindPath();
  }

  function selectFlow(flowId: string | undefined): void {
    flowPlayback = updateFlowPlayback(flowPlayback, { type: 'select', flowId });
  }

  function toggleFlowPlayback(): void {
    updateFlowPlaybackStatus(flowPlaybackController?.toggle());
  }

  function updateFlowPlaybackController(controller: FlowPlaybackController | undefined): void {
    flowPlaybackController = controller;
    updateFlowPlaybackStatus(controller?.snapshot());
  }

  function updateFlowPlaybackStatus(snapshot: FlowPlaybackSnapshot | undefined): void {
    if (snapshot === undefined || flowPlayback.flowId === undefined) return;
    flowPlayback = updateFlowPlayback(flowPlayback, { type: 'status', status: snapshot.status });
  }

  function previousFlowStep(): void {
    updateFlowPlaybackStatus(flowPlaybackController?.previous());
  }

  function nextFlowStep(): void {
    updateFlowPlaybackStatus(flowPlaybackController?.next());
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

  function openFlowSource(flowId: string): void {
    const diagram = flowDiagrams.find(({ id }) => id === flowId);
    if (diagram === undefined) return;
    onOpenDeclaration({
      source: diagram.declaration?.sourceName ?? diagram.sourceIdentity,
      line: diagram.declaration?.line ?? 1,
      column: diagram.declaration?.column ?? 1,
    });
  }

  async function openFlowSequence(flowId: string): Promise<void> {
    const diagram = flowDiagrams.find(({ id }) => id === flowId);
    if (diagram === undefined) return;
    const ownerDiagramIdentity = diagramIdentity;
    const generation = ++sequenceGeneration;
    const fileName = diagram.sourceIdentity.split('/').at(-1) ?? diagram.sourceIdentity;
    sequenceTabs = new Map(sequenceTabs).set(ownerDiagramIdentity, { flow: diagram, fileName, generation });
    try {
      const { createFlowSequenceRenderer } = await import('./flow-sequence-renderer');
      const theme = document.body.classList.contains('vscode-light') ? 'light' : 'dark';
      const renderer = await createFlowSequenceRenderer({ theme });
      const rendered = await renderer.render({ diagram, renderId: `archinsight-flow-${generation}` });
      updateFlowSequenceSvg(ownerDiagramIdentity, generation, rendered.svg);
    } catch (error) {
      updateFlowSequenceSvg(
        ownerDiagramIdentity,
        generation,
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 120" role="img" aria-label="Flow sequence rendering failed"><text x="20" y="60" fill="currentColor">${escapeXml(error instanceof Error ? error.message : String(error))}</text></svg>`
      );
    }
  }

  function updateFlowSequenceSvg(ownerDiagramIdentity: string, generation: number, renderedSvg: string): void {
    const state = sequenceTabs.get(ownerDiagramIdentity);
    if (state?.generation !== generation) return;
    sequenceTabs = new Map(sequenceTabs).set(ownerDiagramIdentity, { ...state, svg: renderedSvg });
  }

  function closeFlowSequence(): void {
    if (!sequenceTabs.has(diagramIdentity)) return;
    const next = new Map(sequenceTabs);
    next.delete(diagramIdentity);
    sequenceTabs = next;
  }

  function escapeXml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]!);
  }
</script>

<section class:inactive={!active} class="workspace-editor">
  {#if active}
    <QueryEditorPanel
      {diagramMode}
      {query}
      {queryParameters}
      {queryVisible}
      {queryDocument}
      {queryEditingAvailable}
      diagramControlsDisabled={sequenceFlow !== undefined}
      {projectQueries}
      {selectedQuery}
      {onSelectProjectQuery}
      {onOpenQueryFile}
      {queryPanelHeight}
      {deploymentEnvironments}
      {deploymentEnvironment}
      deploymentPickerOpen={deploymentPickerOpen && deploymentPickerAnchor === undefined}
      onSelectDiagramMode={selectDiagramMode}
      onSelectDeploymentEnvironment={selectDeploymentEnvironment}
      onCloseDeploymentPicker={closeDeploymentPicker}
      {onToggleQuery}
      {onQueryChange}
      {onQueryParameterChange}
      {onQueryPanelHeightChange}
    >
      <svelte:fragment slot="leading-actions">
        <slot name="leading-actions"></slot>
        {#if sequenceFlow !== undefined}
          <button
            aria-label="Back to architecture"
            class="sequence-back-action"
            title="Back to architecture"
            type="button"
            on:click={closeFlowSequence}
          >
            <span class="codicon codicon-arrow-left" aria-hidden="true"></span>
          </button>
        {/if}
        {#if onCancelResult !== undefined}
          {#if resultLoading}
            <button
              aria-label="Cancel rendering"
              class="result-rendering"
              title="Cancel rendering"
              type="button"
              on:click={onCancelResult}
            >
              <span aria-hidden="true" class="result-rendering-indicator"></span>
            </button>
          {:else}
            <span aria-hidden="true" class="result-rendering-placeholder"></span>
          {/if}
        {/if}
      </svelte:fragment>
      <FindPathActions
        slot="mode-actions"
        mode={findPathMode}
        {isolateMode}
        {deploymentMode}
        {diffMode}
        flow={playbackFlow}
        flowPlaybackState={flowPlayback}
        onCancel={onCancelFindPath}
        onBackQuickAction={backQuickAction}
        onCloseQuickActions={closeQuickActions}
        {onCancelDiff}
        onReverse={reverseFindPath}
        onPreviousFlowStep={previousFlowStep}
        onToggleFlowPlayback={toggleFlowPlayback}
        onNextFlowStep={nextFlowStep}
        onBackFlowPlayback={closeFlowPlayback}
        onCloseFlowPlayback={closeFlowPlaybackStack}
      />
      <DiagramActions
        slot="diagram-actions"
        onZoomIn={onZoomIn}
        onZoomOut={onZoomOut}
        onFitDiagram={onFitDiagram}
        onActualSize={onActualSize}
      />
      <svelte:fragment slot="view-actions">
        {#if codeViewAvailable}
          <EditorViewActions
            {viewMode}
            onSelectViewMode={onSelectViewMode}
          />
        {/if}
      </svelte:fragment>
      <RefreshActions
        slot="refresh-actions"
        {refreshDisabled}
        onRefresh={onRefresh}
      />
    </QueryEditorPanel>
  {/if}

  <section class:no-toolbar={!active} class="editor-slot">
    <EditorPanel
      {active}
      svg={displayedSvg}
      diagramNotice={displayedNotice}
      {diagramIdentity}
      {diagramMode}
      {transitionRequest}
      queryResult={displayedQueryResult}
      {viewMode}
      {diagramScale}
      {diagramFit}
      {editorSplitRatio}
      {messages}
      {messagesVisible}
      {showMessagesPanel}
      {workAreaStyle}
      bind:editorHost
      bind:messagesPanel
      {emptyStrategy}
      {onEmptyAction}
      {onEditorSplitRatioChange}
      {onDiagramVisibleScaleChange}
      {onDiagramScaleChange}
      {onOpenDeclaration}
      {quickActionMetadata}
      {findPathMode}
      {isolateMode}
      {deploymentMode}
      {deploymentEnvironments}
      {deploymentEnvironment}
      {deploymentPickerOpen}
      {deploymentPickerAnchor}
      {versioningAvailable}
      {declarationNavigationAvailable}
      {diffPickerState}
      {diffPickerAnchor}
      onSelectDeploymentEnvironment={selectDeploymentEnvironment}
      onCloseDeploymentPicker={closeDeploymentPicker}
      {onSelectDiffRevision}
      {onCompareDiff}
      {onCloseDiffPicker}
      onDiagramQuickAction={executeDiagramQuickAction}
      onSelectPathTarget={selectPathTarget}
      {onBeginMessagesResize}
      {flowDiagrams}
      selectedFlowId={flowPlayback.flowId}
      {sequenceFlow}
      onFlowPlaybackControllerChange={updateFlowPlaybackController}
      onSelectFlow={selectFlow}
      onOpenFlowSource={openFlowSource}
      {infrastructureFlowImpacts}
    />
  </section>
</section>

<style>
  .workspace-editor {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .workspace-editor.inactive {
    grid-template-rows: minmax(0, 1fr);
  }

  .editor-slot {
    display: grid;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
  }

  .editor-slot.no-toolbar {
    min-height: 0;
  }

  .sequence-back-action,
  .result-rendering,
  .result-rendering-placeholder {
    width: 26px;
    height: 26px;
    flex: 0 0 26px;
  }

  .sequence-back-action {
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: var(--archinsight-control-bg, #2a2a2a);
    color: var(--archinsight-foreground, #eeeeee);
    font-size: 16px;
  }

  .sequence-back-action:hover,
  .sequence-back-action:focus-visible {
    background: var(--archinsight-control-hover-bg, #343434);
  }

  .result-rendering {
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: var(--archinsight-control-bg, #2a2a2a);
    color: var(--color-primary, var(--vscode-progressBar-background, #0e70c0));
  }

  .result-rendering:hover,
  .result-rendering:focus-visible {
    background: var(--archinsight-control-hover-bg, #343434);
    outline: none;
  }

  .result-rendering-indicator {
    width: 10px;
    height: 10px;
    border: 1.5px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: result-rendering-spin 700ms linear infinite;
  }

  @keyframes result-rendering-spin {
    to { transform: rotate(360deg); }
  }

  @media (prefers-reduced-motion: reduce) {
    .result-rendering-indicator { animation: none; }
  }
</style>
