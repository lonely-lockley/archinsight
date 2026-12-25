<script context="module" lang="ts">
  import type * as Monaco from 'monaco-editor';
  import type { DiagramMode } from './workspace-types';
  import { registerQueryLanguage } from './query-monaco';
</script>

<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { queryVariableOccurrences, type QueryParameterValue } from '@insight/language/query-editor-runtime';
  import DiagramToolbar from './DiagramToolbar.svelte';

  export let diagramMode: DiagramMode;
  export let query: string;
  export let queryParameters: Readonly<Record<string, QueryParameterValue>> | undefined = undefined;
  export let queryVisible = false;
  export let queryDocument = false;
  export let queryEditingAvailable = true;
  export let diagramControlsDisabled = false;
  export let projectQueries: readonly { readonly name: string; readonly paths: readonly string[]; readonly view?: string }[] = [];
  export let selectedQuery: string | undefined = undefined;
  export let onSelectProjectQuery: (name: string) => void = () => {};
  export let onOpenQueryFile: ((path: string) => void) | undefined = undefined;
  export let queryPanelHeight = 118;
  export let onSelectDiagramMode: (mode: DiagramMode) => void;
  export let deploymentEnvironments: readonly { readonly id: string; readonly name?: string }[] = [];
  export let deploymentEnvironment: string | undefined = undefined;
  export let deploymentPickerOpen = false;
  export let onSelectDeploymentEnvironment: (environment: string) => void = () => {};
  export let onCloseDeploymentPicker: () => void = () => {};
  export let onToggleQuery: () => void;
  export let onQueryChange: (query: string) => void;
  export let onQueryParameterChange: (name: string, value: QueryParameterValue | undefined) => void = () => {};
  export let onQueryPanelHeightChange: (height: number) => void;

  const minQueryPanelHeight = 80;
  const maxQueryPanelHeight = 360;
  let monaco: typeof Monaco | undefined;
  let queryHost: HTMLDivElement;
  let queryEditor: Monaco.editor.IStandaloneCodeEditor | undefined;
  let queryModel: Monaco.editor.ITextModel | undefined;
  let suppressQueryChange = false;
  let resizeStart: { pointerId: number; startY: number; height: number } | undefined;
  let invalidParameter: string | undefined;

  $: requiredParameters = [...new Set(queryVariableOccurrences(query).map((item) => item.name))]
    .filter((name) => name !== 'context' && name !== 'tab').sort();
  $: normalizedQueryPanelHeight = clampQueryPanelHeight(queryPanelHeight);
  $: queryEditorStyle = queryVisible && !queryDocument
    ? requiredParameters.length > 0
      ? `grid-template-rows: 36px auto ${normalizedQueryPanelHeight}px 6px;`
      : `grid-template-rows: 36px ${normalizedQueryPanelHeight}px 6px;`
    : requiredParameters.length > 0
      ? 'grid-template-rows: 36px auto;'
      : 'grid-template-rows: 36px;';
  $: {
    if (queryVisible && !queryDocument) void ensureQueryEditor();
    else disposeQueryEditor();
  }
  $: if (queryModel !== undefined && !suppressQueryChange && queryModel.getValue() !== query) {
    suppressQueryChange = true;
    queryModel.setValue(query);
    suppressQueryChange = false;
  }
  $: if (queryEditor !== undefined) void tick().then(() => queryEditor?.layout());

  onDestroy(() => {
    stopQueryResize();
    disposeQueryEditor();
  });

  async function ensureQueryEditor(): Promise<void> {
    await tick();
    if (!queryVisible || queryDocument || queryHost === undefined || queryEditor !== undefined) return;
    monaco = await import('monaco-editor/editor/editor.api');
    registerQueryLanguage(monaco);
    queryModel = monaco.editor.createModel(query, 'archinsight-query');
    queryEditor = monaco.editor.create(queryHost, {
      model: queryModel,
      automaticLayout: true,
      fontSize: 12,
      lineNumbers: 'off',
      minimap: { enabled: false },
      overviewRulerLanes: 0,
      renderLineHighlight: 'none',
      scrollBeyondLastLine: false,
      wordWrap: 'on',
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 }
    });
    queryModel.onDidChangeContent(() => {
      if (!suppressQueryChange && queryModel !== undefined) onQueryChange(queryModel.getValue());
    });
  }

  function disposeQueryEditor(): void {
    queryEditor?.dispose();
    queryEditor = undefined;
    queryModel?.dispose();
    queryModel = undefined;
  }

  function beginQueryResize(event: PointerEvent): void {
    event.preventDefault();
    resizeStart = { pointerId: event.pointerId, startY: event.clientY, height: normalizedQueryPanelHeight };
    window.addEventListener('pointermove', resizeQueryPanel);
    window.addEventListener('pointerup', stopQueryResize, { once: true });
  }

  function resizeQueryPanel(event: PointerEvent): void {
    if (resizeStart === undefined || event.pointerId !== resizeStart.pointerId) return;
    onQueryPanelHeightChange(clampQueryPanelHeight(resizeStart.height + event.clientY - resizeStart.startY));
  }

  function stopQueryResize(): void {
    resizeStart = undefined;
    window.removeEventListener('pointermove', resizeQueryPanel);
  }

  function clampQueryPanelHeight(value: number): number {
    return Math.max(minQueryPanelHeight, Math.min(maxQueryPanelHeight, value));
  }

  function parameterChanged(name: string, text: string): void {
    invalidParameter = undefined;
    if (text.trim() === '') {
      onQueryParameterChange(name, undefined);
      return;
    }
    try {
      const value = JSON.parse(text) as unknown;
      if (!validParameter(value)) throw new Error('Expected null, boolean, finite number, string, or a list of these values');
      onQueryParameterChange(name, value);
    } catch (error) {
      invalidParameter = `${name}: ${error instanceof Error ? error.message : 'Invalid JSON value'}`;
    }
  }

  function validParameter(value: unknown): value is QueryParameterValue {
    return value === null || typeof value === 'string' || typeof value === 'boolean'
      || (typeof value === 'number' && Number.isFinite(value))
      || (Array.isArray(value) && value.every(validParameter));
  }
</script>

<section class:query-open={queryVisible} class="query-editor" style={queryEditorStyle}>
  <DiagramToolbar
    {diagramMode}
    {queryDocument}
    {queryEditingAvailable}
    {queryVisible}
    {diagramControlsDisabled}
    {projectQueries}
    {selectedQuery}
    {onSelectProjectQuery}
    {onOpenQueryFile}
    {onSelectDiagramMode}
    {deploymentEnvironments}
    {deploymentEnvironment}
    {deploymentPickerOpen}
    {onSelectDeploymentEnvironment}
    {onCloseDeploymentPicker}
    {onToggleQuery}
  >
    <svelte:fragment slot="leading-actions"><slot name="leading-actions"></slot></svelte:fragment>
    <svelte:fragment slot="diagram-actions"><slot name="diagram-actions"></slot></svelte:fragment>
    <svelte:fragment slot="view-actions"><slot name="view-actions"></slot></svelte:fragment>
    <svelte:fragment slot="refresh-actions"><slot name="refresh-actions"></slot></svelte:fragment>
    <svelte:fragment slot="mode-actions"><slot name="mode-actions"></slot></svelte:fragment>
  </DiagramToolbar>

  {#if requiredParameters.length > 0}
    <section class="query-parameters" aria-label="Query parameters">
      {#each requiredParameters as name (name)}
        <label><span>${name}</span><input aria-label={`Parameter ${name}`} value={queryParameters?.[name] === undefined ? '' : JSON.stringify(queryParameters[name])} placeholder="JSON value" on:change={(event) => parameterChanged(name, event.currentTarget.value)} /></label>
      {/each}
      {#if invalidParameter !== undefined}<span class="parameter-error" role="alert">{invalidParameter}</span>{/if}
    </section>
  {/if}

  {#if queryVisible && !queryDocument}
    <section class="query-panel" aria-label="Graph query"><div bind:this={queryHost} class="query-monaco"></div></section>
    <div class="query-resize" role="separator" aria-orientation="horizontal" aria-label="Resize query editor" on:pointerdown={beginQueryResize}></div>
  {/if}
</section>

<style>
  .query-editor { display: grid; min-width: 0; min-height: 0; }
  .query-parameters { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; padding: 6px 12px; border-bottom: 1px solid var(--archinsight-border, #333); background: var(--archinsight-toolbar-bg, #242424); font-size: 12px; }
  .query-parameters label { display: inline-flex; gap: 6px; align-items: center; }
  .query-parameters input { width: 150px; padding: 3px 6px; color: inherit; background: var(--archinsight-control-bg, #2a2a2a); border: 1px solid var(--archinsight-border, #444); }
  .parameter-error { color: var(--archinsight-danger, var(--vscode-errorForeground, #f48771)); }
  .query-panel { display: grid; min-width: 0; min-height: 0; background: var(--archinsight-toolbar-bg, #242424); }
  .query-monaco { width: 100%; height: 100%; min-height: 0; overflow: hidden; background: var(--archinsight-panel-bg, #1f1f1f); }
  .query-resize { position: relative; z-index: 4; min-height: 6px; cursor: row-resize; border-top: 1px solid var(--archinsight-border, #151515); border-bottom: 1px solid var(--archinsight-border-strong, #3b3b3b); background: var(--archinsight-resize-bg, #262626); }
  .query-resize:hover { background: color-mix(in srgb, var(--archinsight-resize-hover-bg, var(--color-primary)) 27%, transparent); }
</style>
