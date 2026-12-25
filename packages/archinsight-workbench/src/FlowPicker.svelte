<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { FlowSequenceDiagram } from '@insight/language/diagram-viewer-runtime';
  import { filterFlowDiagrams } from './flow-picker-model';
  import './overlay-picker.css';

  export let flows: readonly FlowSequenceDiagram[] = [];
  export let selectedFlowId: string | undefined = undefined;
  export let title = 'Flows';
  export let sourceNavigationAvailable = true;
  export let onSelect: (flowId: string | undefined) => void = () => {};
  export let onOpenSource: (flowId: string) => void = () => {};
  export let onClose: () => void = () => {};

  let host: HTMLDivElement;
  let filter = '';
  let flowSet = '';

  $: filteredFlows = filterFlowDiagrams(flows, filter);
  $: {
    const nextFlowSet = flows.map(({ id }) => id).join('\0');
    if (nextFlowSet !== flowSet) filter = '';
    flowSet = nextFlowSet;
  }

  onMount(() => {
    window.addEventListener('pointerdown', handleWindowPointerDown);
    window.addEventListener('keydown', handleWindowKeydown);
  });

  onDestroy(() => {
    window.removeEventListener('pointerdown', handleWindowPointerDown);
    window.removeEventListener('keydown', handleWindowKeydown);
  });

  function handleWindowPointerDown(event: PointerEvent): void {
    if (event.target instanceof Node && !host.contains(event.target)) onClose();
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onClose();
  }
</script>

<div bind:this={host} class="archinsight-picker flow-picker" role="dialog" aria-label={title} on:wheel|stopPropagation>
  <span class="archinsight-picker__title">{title}</span>
  {#if flows.length > 1}
    <input class="archinsight-picker__control flow-filter" bind:value={filter} aria-label="Filter flows" placeholder="Filter flows" type="search" />
  {/if}
  <div class="archinsight-picker__options flow-options" role="listbox">
    {#each filteredFlows as flow (flow.id)}
      <div class:flow-option--selected={flow.id === selectedFlowId} class:without-source={!sourceNavigationAvailable} class="flow-option">
        <button
          aria-selected={flow.id === selectedFlowId}
          class="archinsight-picker__option flow-choice"
          role="option"
          type="button"
          on:click={() => onSelect(flow.id === selectedFlowId ? undefined : flow.id)}
        >
          <span>{flow.title}</span>
          <small class="archinsight-picker__muted">{flow.id}{flow.description === undefined ? '' : ` · ${flow.description}`}</small>
        </button>
        {#if sourceNavigationAvailable}
          <button aria-label={`Go to ${flow.title} flow source`} class="flow-source" title="Go to flow source" type="button" on:click={() => onOpenSource(flow.id)}>
            <span class="archinsight-picker__source-icon" aria-hidden="true">⌘</span>
          </button>
        {/if}
      </div>
    {/each}
    {#if filteredFlows.length === 0}
      <div class="archinsight-picker__message">{flows.length === 0 ? 'No flows are available' : 'No matching flows'}</div>
    {/if}
  </div>
  <div class="archinsight-picker__footer">
    {#if selectedFlowId !== undefined}<button class="archinsight-picker__button" type="button" on:click={() => onSelect(undefined)}>Stop playback</button>{/if}
    <button class="archinsight-picker__button" type="button" on:click={onClose}>Close</button>
  </div>
</div>

<style>
  .flow-filter { margin: 6px 0; }
  .flow-option { display: grid; grid-template-columns: minmax(0, 1fr) 32px; border-radius: 4px; background: var(--archinsight-control-bg, #2a2a2a); }
  .flow-option.without-source { grid-template-columns: minmax(0, 1fr); }
  .flow-option + .flow-option { margin-top: 3px; }
  .flow-option--selected { background: var(--archinsight-control-active-bg, #354436); }
  .flow-option .flow-choice { margin: 0; background: transparent; }
  .flow-source { border: 0; border-left: 1px solid var(--archinsight-border, #454545); border-radius: 0 4px 4px 0; background: transparent; color: inherit; }
  .flow-source:hover, .flow-source:focus-visible { background: var(--archinsight-control-hover-bg, #343434); }
</style>
