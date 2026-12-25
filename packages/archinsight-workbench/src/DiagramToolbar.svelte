<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { BUILTIN_VIEW_DEFINITIONS, type BuiltinViewDefinition } from '@insight/language/diagram-viewer-runtime';
  import DeploymentEnvironmentPicker from './DeploymentEnvironmentPicker.svelte';
  import type { DiagramMode } from './workspace-types';

  export let diagramMode: DiagramMode;
  export let queryDocument = false;
  export let queryEditingAvailable = true;
  export let queryVisible = false;
  export let diagramControlsDisabled = false;
  export let projectQueries: readonly { readonly name: string; readonly paths: readonly string[]; readonly view?: string }[] = [];
  export let selectedQuery: string | undefined = undefined;
  export let onSelectProjectQuery: (name: string) => void = () => {};
  export let onOpenQueryFile: ((path: string) => void) | undefined = undefined;
  export let onSelectDiagramMode: (mode: DiagramMode) => void;
  export let deploymentEnvironments: readonly { readonly id: string; readonly name?: string }[] = [];
  export let deploymentEnvironment: string | undefined = undefined;
  export let deploymentPickerOpen = false;
  export let onSelectDeploymentEnvironment: (environment: string) => void = () => {};
  export let onCloseDeploymentPicker: () => void = () => {};
  export let onToggleQuery: () => void = () => {};

  let customViewPickerHost: HTMLDivElement;
  let customViewPickerOpen = false;

  $: viewControls = BUILTIN_VIEW_DEFINITIONS
    .filter((definition) => definition.lifecycle === 'stable' && (!queryDocument || (definition.environment === 'single-relevant' && definition.id === diagramMode)))
    .map((definition) => ({ definition, mode: diagramModeForDefinition(definition) }));
  $: customViews = queryDocument ? [] : projectQueries.filter((query) => query.view === undefined);
  $: if (diagramControlsDisabled) customViewPickerOpen = false;

  onMount(() => {
    window.addEventListener('pointerdown', handleWindowPointerDown);
    window.addEventListener('keydown', handleWindowKeydown);
  });
  onDestroy(() => {
    window.removeEventListener('pointerdown', handleWindowPointerDown);
    window.removeEventListener('keydown', handleWindowKeydown);
  });

  function handleWindowPointerDown(event: PointerEvent): void {
    if (customViewPickerOpen && event.target instanceof Node && !customViewPickerHost?.contains(event.target)) {
      customViewPickerOpen = false;
    }
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (customViewPickerOpen && event.key === 'Escape') {
      event.preventDefault();
      customViewPickerOpen = false;
    }
  }

  function toggleCustomViewPicker(): void {
    customViewPickerOpen = !customViewPickerOpen;
    if (customViewPickerOpen && deploymentPickerOpen) onCloseDeploymentPicker();
  }

  function selectProjectQuery(name: string): void {
    customViewPickerOpen = false;
    onSelectProjectQuery(name);
  }

  function openProjectQuery(path: string): void {
    customViewPickerOpen = false;
    onOpenQueryFile?.(path);
  }

  function diagramModeForDefinition(definition: BuiltinViewDefinition): DiagramMode {
    return definition.id === 'no-filter' ? 'default' : definition.id;
  }

  function positionEnvironmentPicker(picker: HTMLDivElement) {
    const anchor = picker.parentElement!;
    const margin = 8;
    const gap = 6;
    const viewport = document.documentElement;

    function updatePosition(): void {
      const { right, bottom } = anchor.getBoundingClientRect();
      const { width } = picker.getBoundingClientRect();
      const left = Math.max(margin, Math.min(right, viewport.clientWidth - margin) - width);
      const top = Math.max(margin, bottom + gap);

      picker.style.left = `${left}px`;
      picker.style.top = `${top}px`;
      picker.style.setProperty('--archinsight-environment-picker-max-height', `${Math.max(0, viewport.clientHeight - top - margin)}px`);
    }

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return { destroy: () => window.removeEventListener('resize', updatePosition) };
  }
</script>

<header class="toolbar">
  <slot name="leading-actions"></slot>

  <div class:has-custom-views={customViews.length > 0} class="diagram-modes tool-group" aria-label="View query preset">
    {#each viewControls as control (control.definition.id)}
      {#if control.definition.environment === 'single-relevant'}
        <div class="deployment-picker-host">
          <button aria-expanded={deploymentPickerOpen && !diagramControlsDisabled} aria-haspopup="listbox" aria-label={`${control.definition.label} view`} class:active-mode={selectedQuery === undefined && diagramMode === control.mode} class="has-tooltip" data-tooltip={control.definition.label} disabled={diagramControlsDisabled} type="button" on:click={() => onSelectDiagramMode(control.mode)}>
            <span aria-hidden="true">{control.definition.shortLabel}</span>
          </button>
          {#if deploymentPickerOpen && !diagramControlsDisabled}
            <div class="environment-picker-position" use:positionEnvironmentPicker>
              <DeploymentEnvironmentPicker
                environments={deploymentEnvironments}
                selectedEnvironment={deploymentEnvironment}
                onSelect={onSelectDeploymentEnvironment}
                onClose={onCloseDeploymentPicker}
              />
            </div>
          {/if}
        </div>
      {:else}
        <button aria-label={`${control.definition.label} view`} class:active-mode={selectedQuery === undefined && diagramMode === control.mode} class="has-tooltip" data-tooltip={control.definition.label} disabled={diagramControlsDisabled} type="button" on:click={() => onSelectDiagramMode(control.mode)}>
          <span aria-hidden="true">{control.definition.shortLabel}</span>
        </button>
      {/if}
    {/each}
    {#if customViews.length > 0}
      <div class="custom-view-picker-host" bind:this={customViewPickerHost}>
        <button
          aria-expanded={customViewPickerOpen}
          aria-haspopup="listbox"
          aria-label="Custom view"
          class:active-mode={selectedQuery !== undefined}
          class="custom-view-trigger"
          disabled={diagramControlsDisabled}
          type="button"
          on:click={toggleCustomViewPicker}
        >
          <span>{customViews.some((query) => query.name === selectedQuery) ? selectedQuery : 'Custom'}</span>
          <i class="codicon codicon-chevron-down" aria-hidden="true"></i>
        </button>
        {#if customViewPickerOpen}
          <div class="custom-view-picker" role="listbox" aria-label="Project views">
            {#each customViews as projectQuery (projectQuery.name)}
              <div class:selected={projectQuery.name === selectedQuery} class="custom-view-option">
                <button
                  aria-selected={projectQuery.name === selectedQuery}
                  class="custom-view-choice"
                  role="option"
                  type="button"
                  on:click={() => selectProjectQuery(projectQuery.name)}
                >
                  <span>{projectQuery.name}</span>
                  {#if projectQuery.paths.length > 1}<small>conflict</small>{/if}
                </button>
                {#if onOpenQueryFile !== undefined}
                  <button
                    aria-label={`Go to ${projectQuery.name} query file`}
                    class="custom-view-open has-tooltip"
                    data-tooltip={projectQuery.paths.length === 1 ? 'Go to query file' : 'Query name is ambiguous'}
                    disabled={projectQuery.paths.length !== 1}
                    type="button"
                    on:click={() => openProjectQuery(projectQuery.paths[0]!)}
                  >
                    <span class="declaration-icon" aria-hidden="true">⌘</span>
                  </button>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>

  {#if !queryDocument && queryEditingAvailable}
    <div class="query-actions tool-group" aria-label="Query actions">
      <button aria-label="Edit query" class:active-tool={queryVisible} class="icon-button has-tooltip" data-tooltip="Edit query" disabled={diagramControlsDisabled} type="button" on:click={onToggleQuery}>
        <span aria-hidden="true" class="query-icon"></span>
      </button>
    </div>
  {/if}

  <slot name="diagram-actions"></slot>
  <slot name="view-actions"></slot>
  <slot name="refresh-actions"></slot>
  <slot name="mode-actions"></slot>
</header>

<style>
  .toolbar { display: flex; align-items: center; gap: 1px; height: 36px; box-sizing: border-box; padding: 0 12px; border-bottom: 1px solid var(--archinsight-border, #333333); background: var(--archinsight-toolbar-bg, #242424); }
  .icon-button { display: inline-grid; place-items: center; width: 32px; height: 26px; padding: 0; border: 0; border-radius: 4px; background: var(--archinsight-control-bg, #2a2a2a); color: var(--archinsight-foreground, #eeeeee); font-size: 14px; line-height: 1; }
  .icon-button:hover { background: var(--archinsight-control-hover-bg, #343434); }
  .icon-button.active-tool { background: var(--archinsight-control-active-bg, #354436); color: var(--archinsight-control-active-fg, #ffffff); }
  .has-tooltip { position: relative; }
  .has-tooltip::after { position: absolute; top: calc(100% + 8px); left: 50%; z-index: 30; max-width: 220px; padding: 6px 8px; border: 1px solid var(--archinsight-tooltip-border, #444444); border-radius: 4px; background: var(--archinsight-tooltip-bg, #181818); color: var(--archinsight-tooltip-fg, var(--archinsight-foreground, #eeeeee)); content: attr(data-tooltip); font-size: 12px; font-weight: 500; line-height: 1.25; opacity: 0; pointer-events: none; text-align: center; transform: translate(-50%, -2px); transition: opacity 120ms ease, transform 120ms ease; transition-delay: 0ms; white-space: nowrap; }
  .has-tooltip:hover::after, .has-tooltip:focus-visible::after { opacity: 1; transform: translate(-50%, 0); transition-delay: 300ms; }
  .tool-group { display: inline-flex; align-items: center; flex: 0 0 auto; height: 28px; margin-left: 6px; border: 1px solid var(--archinsight-border, #3a3a3a); border-radius: 4px; background: var(--archinsight-control-group-bg, #202020); }
  .tool-group button { height: 26px; border: 0; border-radius: 0; background: var(--archinsight-control-bg, #2a2a2a); color: var(--archinsight-foreground, #eeeeee); }
  .tool-group button + button { border-left: 1px solid var(--archinsight-border, #3a3a3a); }
  .tool-group button:first-child { border-radius: 3px 0 0 3px; }
  .tool-group button:last-child { border-radius: 0 3px 3px 0; }
  .tool-group button:only-child { border-radius: 3px; }
  .tool-group button:disabled { background: var(--archinsight-control-bg, #2a2a2a); color: var(--archinsight-disabled-foreground, #666666); cursor: not-allowed; }
  .diagram-modes { margin-right: 0; }
  .diagram-modes button { width: auto; min-width: 32px; padding: 0 7px; font-size: 11px; font-weight: 500; letter-spacing: 0; }
  .diagram-modes button.active-mode { background: var(--archinsight-control-active-bg, #354436); color: var(--archinsight-control-active-fg, #ffffff); font-weight: 500; }
  .diagram-modes button:hover { background: var(--archinsight-control-hover-bg, #343434); color: var(--archinsight-foreground, #eeeeee); }
  .diagram-modes button:disabled:hover, .diagram-modes button.active-mode:disabled, .diagram-modes button.active-mode:disabled:hover { background: var(--archinsight-control-bg, #2a2a2a); color: var(--archinsight-disabled-foreground, #666666); }
  .diagram-modes button.active-mode:hover { background: var(--archinsight-control-active-bg, #354436); color: var(--archinsight-control-active-fg, #ffffff); }
  .custom-view-picker-host { position: relative; align-self: stretch; border-left: 1px solid var(--archinsight-border, #3a3a3a); }
  .diagram-modes .custom-view-trigger { display: flex; align-items: center; gap: 5px; width: 88px; border-radius: 0 3px 3px 0; }
  .custom-view-trigger > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .custom-view-trigger .codicon { flex: 0 0 auto; margin-left: auto; font-size: 12px; }
  .custom-view-picker { position: absolute; top: calc(100% + 6px); right: 0; z-index: 80; min-width: 220px; padding: 4px; border: 1px solid var(--archinsight-border, #454545); border-radius: 4px; background: var(--archinsight-toolbar-bg, #242424); box-shadow: var(--archinsight-shadow, 0 10px 28px rgb(0 0 0 / 35%)); }
  .custom-view-option { display: grid; grid-template-columns: minmax(0, 1fr) 30px; min-height: 32px; border-radius: 3px; }
  .custom-view-option:hover, .custom-view-option.selected { background: var(--archinsight-control-hover-bg, #343434); }
  .custom-view-option.selected { background: var(--archinsight-control-active-bg, #354436); }
  .diagram-modes .custom-view-option button { width: auto; height: auto; min-width: 0; min-height: 32px; border-radius: 0; background: transparent; }
  .diagram-modes .custom-view-choice { display: flex; align-items: center; gap: 7px; justify-content: space-between; overflow: hidden; padding: 0 8px; text-align: left; }
  .custom-view-choice > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .custom-view-choice small { color: var(--archinsight-muted, #a8a8a8); font-size: 10px; }
  .diagram-modes .custom-view-open { display: grid; place-items: center; padding: 0; border-left: 1px solid var(--archinsight-border, #454545); }
  .diagram-modes .custom-view-open:hover, .diagram-modes .custom-view-open:focus-visible { background: var(--archinsight-selection-overlay, rgb(255 255 255 / 8%)); outline: none; }
  .diagram-modes .custom-view-open:disabled { color: var(--archinsight-muted, #666666); cursor: default; }
  .declaration-icon { font: 600 16px/1 system-ui, sans-serif; }
  .deployment-picker-host { position: relative; align-self: stretch; border-left: 1px solid var(--archinsight-border, #3a3a3a); }
  .deployment-picker-host > button { height: 26px; border-radius: 0 3px 3px 0; }
  .diagram-modes.has-custom-views .deployment-picker-host > button { border-radius: 0; }
  .environment-picker-position { position: fixed; width: min(var(--archinsight-picker-width, 280px), calc(100vw - 16px)); z-index: 80; }
  .query-icon { position: relative; display: block; width: 14px; height: 14px; }
  .query-icon::before { position: absolute; top: 2px; left: 1px; width: 10px; height: 11px; border: 1.25px solid currentColor; border-radius: 50% / 18%; content: ""; }
  .query-icon::after { position: absolute; right: -1px; bottom: 1px; width: 9px; height: 7px; background: currentColor; clip-path: polygon(0 0, 100% 0, 62% 45%, 62% 100%, 38% 100%, 38% 45%); content: ""; }
</style>
