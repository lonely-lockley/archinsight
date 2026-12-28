<script lang="ts">
  import { iframeEmbedCode, parseIframeEmbedUrl } from './html-embed-code.js';

  let dialog: HTMLDialogElement;
  let output: HTMLTextAreaElement;
  let address = typeof window === 'undefined' ? '' : parseIframeEmbedUrl(window.location.href)?.href ?? '';
  let feedback: string | undefined;

  $: code = iframeEmbedCode(address);

  export function open(): void {
    feedback = undefined;
    dialog.showModal();
  }

  async function copyCode(): Promise<void> {
    const markup = code;
    if (markup === undefined) return;
    try {
      await navigator.clipboard.writeText(markup);
      if (dialog.open && markup === code) feedback = 'Embed code copied.';
    } catch {
      if (!dialog.open || markup !== code) return;
      output.focus();
      output.select();
      feedback = 'Clipboard unavailable. Copy the selected code manually.';
    }
  }

  function dismissOnBackdrop(event: MouseEvent): void {
    if (event.target === dialog) dialog.close();
  }
</script>

<dialog bind:this={dialog} aria-label="Embed diagram" on:click={dismissOnBackdrop}>
  <div class="embed-dialog-content">
    <header><h2>Embed diagram</h2></header>
    <div class="fields">
      <label>
        HTML file URL
        <input bind:value={address} on:input={() => feedback = undefined} type="url" placeholder="https://example.com/diagram.html" />
      </label>
      {#if address.trim() !== '' && code === undefined}
        <p class="error">Enter an HTTP or HTTPS URL for the exported HTML file.</p>
      {/if}
      <label>
        Embed code
        <textarea bind:this={output} value={code ?? ''} readonly rows="3"></textarea>
      </label>
      {#if feedback !== undefined}<p role="status">{feedback}</p>{/if}
    </div>
    <footer>
      <button type="button" on:click={() => dialog.close()}>Close</button>
      <button type="button" class="primary" disabled={code === undefined} on:click={copyCode}>Copy code</button>
    </footer>
  </div>
</dialog>

<style>
  dialog {
    box-sizing: border-box;
    width: min(520px, calc(100vw - 32px));
    max-height: calc(100dvh - 32px);
    padding: 0;
    border: 1px solid var(--archinsight-border-strong, #474747);
    border-radius: 6px;
    background: var(--archinsight-dialog-bg, #252525);
    color: var(--archinsight-foreground, #eeeeee);
    box-shadow: var(--archinsight-dialog-shadow, 0 18px 50px rgb(0 0 0 / 45%));
  }

  dialog::backdrop {
    background: var(--archinsight-overlay-bg, rgb(0 0 0 / 38%));
    -webkit-backdrop-filter: blur(5px);
    backdrop-filter: blur(5px);
  }

  header, footer {
    display: flex;
    align-items: center;
    padding: 10px 16px;
    border-color: var(--archinsight-border, #3a3a3a);
    border-style: solid;
    border-width: 0;
  }

  header { border-bottom-width: 1px; min-height: 24px; }
  h2 { margin: 0; font-size: 15px; }
  footer { justify-content: flex-end; gap: 8px; border-top-width: 1px; }
  .fields { display: grid; gap: 12px; padding: 12px 16px; }
  label { display: grid; gap: 6px; min-width: 0; font-size: 12px; }
  p { margin: 0; font-size: 12px; }
  .error { color: var(--archinsight-error, #f48771); }

  input, textarea, button {
    box-sizing: border-box;
    border: 1px solid var(--archinsight-border-strong, #474747);
    border-radius: 4px;
    background: var(--archinsight-control-bg, #2a2a2a);
    color: inherit;
    font: inherit;
    font-size: 12px;
    padding: 7px 9px;
  }

  input, textarea { width: 100%; }
  textarea { resize: vertical; font-family: monospace; }
  button:not(:disabled):hover { background: var(--archinsight-control-hover-bg, #343434); }
  button.primary { background: var(--archinsight-control-active-bg, #36511f); color: var(--archinsight-control-active-fg, #ffffff); }
  button.primary:not(:disabled):hover { filter: brightness(1.15); background: var(--archinsight-control-active-bg, #36511f); }
  button:disabled { opacity: .5; }
</style>
