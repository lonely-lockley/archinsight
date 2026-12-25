<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { FlowInfrastructureImpact } from '@insight/language/diagram-viewer-runtime';
  import './overlay-picker.css';

  export let impacts: readonly FlowInfrastructureImpact[] = [];
  export let sourceNavigationAvailable = true;
  export let onSelect: (flowId: string) => void = () => {};
  export let onOpenSource: (flowId: string) => void = () => {};
  export let onClose: () => void = () => {};

  let host: HTMLDivElement;
  let filter = '';
  $: query = filter.trim().toLocaleLowerCase();
  $: filtered = impacts.filter((impact) => query.length === 0 || [
    impact.flowId, impact.title, impact.environment, impact.kinds.join(' '),
    impact.ordinals.join(' '), ...impact.evidencePaths.map((path) => path.join(' '))
  ].some((value) => value?.toLocaleLowerCase().includes(query) === true));

  onMount(() => {
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeydown);
  });
  onDestroy(() => {
    window.removeEventListener('pointerdown', handlePointerDown);
    window.removeEventListener('keydown', handleKeydown);
  });
  function handlePointerDown(event: PointerEvent): void {
    if (event.target instanceof Node && !host.contains(event.target)) onClose();
  }
  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); }
  }
</script>

<div bind:this={host} class="archinsight-picker affected-flow-picker" role="dialog" aria-label="Affected flows" on:wheel|stopPropagation>
  <span class="archinsight-picker__title">Affected flows</span>
  <span class="archinsight-picker__subtitle">Structural exposure, not a proven failure outcome. Unmapped portions may exist.</span>
  {#if impacts.length > 1}<input class="archinsight-picker__control" bind:value={filter} aria-label="Filter affected flows" placeholder="Filter affected flows" type="search" />{/if}
  <div class="archinsight-picker__options" role="listbox">
    {#each filtered as impact (`${impact.flowId}\0${impact.environment ?? ''}`)}
      <div class:without-source={!sourceNavigationAvailable} class="impact-row">
        <button aria-selected="false" class="archinsight-picker__option impact-choice" role="option" type="button" on:click={() => onSelect(impact.flowId)}>
          <span>{impact.title}</span>
          <small class="archinsight-picker__muted">{impact.environment ?? 'unknown environment'} · {impact.kinds.join(', ')} · steps {impact.ordinals.join(', ')}</small>
          <small class="impact-path">{impact.evidencePaths[0]?.join(' → ') ?? impact.infrastructureId}</small>
        </button>
        {#if sourceNavigationAvailable}
          <button aria-label={`Go to ${impact.title} flow source`} class="impact-source" title="Go to flow source" type="button" on:click={() => onOpenSource(impact.flowId)}><span class="archinsight-picker__source-icon" aria-hidden="true">⌘</span></button>
        {/if}
      </div>
    {/each}
    {#if filtered.length === 0}<div class="archinsight-picker__message">No matching affected flows</div>{/if}
  </div>
  <div class="archinsight-picker__footer"><button class="archinsight-picker__button" type="button" on:click={onClose}>Close</button></div>
</div>

<style>
  .affected-flow-picker { --archinsight-picker-width: 360px; }
  .archinsight-picker__control { margin-bottom: 6px; }
  .impact-row { display: grid; grid-template-columns: minmax(0, 1fr) 32px; border-radius: 4px; background: var(--archinsight-control-bg, #2a2a2a); }
  .impact-row.without-source { grid-template-columns: minmax(0, 1fr); }
  .impact-row + .impact-row { margin-top: 3px; }
  .impact-choice { margin: 0; background: transparent; }
  .impact-path { max-width: 100%; overflow: hidden; color: var(--archinsight-muted, #aaa); text-overflow: ellipsis; white-space: nowrap; }
  .impact-source { border: 0; border-left: 1px solid var(--archinsight-border, #454545); border-radius: 0 4px 4px 0; background: transparent; color: inherit; }
  .impact-source:hover, .impact-source:focus-visible { background: var(--archinsight-control-hover-bg, #343434); }
</style>
