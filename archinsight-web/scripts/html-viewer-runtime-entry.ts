import { mount } from 'svelte';
import { instance, type Viz } from '@viz-js/viz';
import '@vscode/codicons/dist/codicon.css';
import HtmlDiagramViewer from '@archinsight/workbench/html-diagram-viewer';
import { decodeHtmlViewerPayload } from '@archinsight/workbench/html-viewer-payload';

const payloadNode = document.getElementById('archinsight-bundle-payload');
const target = document.getElementById('archinsight-viewer');
if (payloadNode === null || target === null) throw new Error('Archinsight HTML viewer host is missing');
let vizPromise: Promise<Viz> | undefined;
async function renderDot(dot: string): Promise<string> {
  vizPromise ??= instance();
  const rendered = (await vizPromise).render(dot, { format: 'svg', engine: 'dot' });
  if (rendered.status === 'failure') {
    throw new Error(rendered.errors.map(({ message }) => message).filter(Boolean).join('\n') || 'Graphviz render failed');
  }
  return rendered.output;
}
void decodeHtmlViewerPayload(payloadNode.textContent ?? '').then((payload) => {
  mount(HtmlDiagramViewer, { target, props: { payload, renderDot } });
}).catch((error: unknown) => {
  target.textContent = 'Could not open the exported diagram.';
  console.error(error);
});
