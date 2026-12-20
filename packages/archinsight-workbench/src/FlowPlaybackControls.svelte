<script lang="ts">
  import type { FlowSequenceDiagram } from '@insight/language';
  import type { FlowPlaybackState } from './flow-playback-model';

  export let flow: FlowSequenceDiagram;
  export let state: FlowPlaybackState;
  export let onToggle: () => void = () => {};
  export let onPrevious: () => void = () => {};
  export let onNext: () => void = () => {};
  export let onRestart: () => void = () => {};
  export let onClose: () => void = () => {};
</script>

<section class="flow-playback-controls" aria-label={`Flow playback: ${flow.title}`}>
  <div class="flow-playback-title"><strong>{flow.title}</strong><small>{state.focusedOrdinal === undefined ? 'Flow playback' : `Step ${state.focusedOrdinal}`}</small></div>
  <button aria-label="Previous flow step" title="Previous step" type="button" on:click={onPrevious}><span class="codicon codicon-debug-step-back" aria-hidden="true"></span></button>
  <button aria-label={state.status === 'playing' ? 'Pause flow playback' : 'Play flow'} title={state.status === 'playing' ? 'Pause' : 'Play'} type="button" on:click={onToggle}><span class={`codicon codicon-${state.status === 'playing' ? 'debug-pause' : 'debug-start'}`} aria-hidden="true"></span></button>
  <button aria-label="Next flow step" title="Next step" type="button" on:click={onNext}><span class="codicon codicon-debug-step-over" aria-hidden="true"></span></button>
  <button aria-label="Restart flow playback" title="Restart" type="button" on:click={onRestart}><span class="codicon codicon-debug-restart" aria-hidden="true"></span></button>
  <button aria-label="Close flow playback" title="Close" type="button" on:click={onClose}><span class="codicon codicon-close" aria-hidden="true"></span></button>
</section>

<style>
  .flow-playback-controls { position: sticky; right: 10px; bottom: 10px; z-index: 90; align-self: end; justify-self: center; display: flex; align-items: center; gap: 2px; margin: 10px; padding: 5px; border: 1px solid var(--archinsight-border, #454545); border-radius: 6px; background: var(--archinsight-toolbar-bg, #242424); color: var(--archinsight-foreground, #eee); box-shadow: var(--archinsight-shadow, 0 4px 14px rgb(0 0 0 / 30%)); }
  .flow-playback-title { display: flex; flex-direction: column; min-width: 120px; max-width: 220px; padding: 0 8px 0 4px; }
  .flow-playback-title strong { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
  .flow-playback-title small { color: var(--archinsight-muted, #aaa); font-size: 10px; }
  button { display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 4px; background: var(--archinsight-control-bg, #2a2a2a); color: inherit; }
  button:hover, button:focus-visible { background: var(--archinsight-control-hover-bg, #343434); }
</style>
