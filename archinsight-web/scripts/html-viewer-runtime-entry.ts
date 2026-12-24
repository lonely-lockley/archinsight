import { mount } from 'svelte';
import { instance, type Viz } from '@viz-js/viz';
import '@vscode/codicons/dist/codicon.css';
import HtmlDiagramViewer from '@archinsight/workbench/html-diagram-viewer';
import {
  htmlBundleSchemaVersion,
  type HtmlDiagramBundlePayload,
} from '@archinsight/workbench/html-viewer-payload';

const payloadNode = document.getElementById('archinsight-bundle-payload');
const target = document.getElementById('archinsight-viewer');
if (payloadNode === null || target === null) throw new Error('Archinsight HTML viewer host is missing');
const payload = JSON.parse(payloadNode.textContent ?? '') as HtmlDiagramBundlePayload;
if (payload.schemaVersion !== htmlBundleSchemaVersion) {
  throw new Error(`Unsupported Archinsight HTML bundle schema '${String(payload.schemaVersion)}'`);
}
let vizPromise: Promise<Viz> | undefined;
async function renderDot(dot: string): Promise<string> {
  vizPromise ??= instance();
  const rendered = (await vizPromise).render(dot, { format: 'svg', engine: 'dot' });
  if (rendered.status === 'failure') {
    throw new Error(rendered.errors.map(({ message }) => message).filter(Boolean).join('\n') || 'Graphviz render failed');
  }
  return rendered.output;
}
mount(HtmlDiagramViewer, { target, props: { payload, renderDot } });
