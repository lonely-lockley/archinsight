import { parentPort } from 'node:worker_threads';
import { instance } from '@viz-js/viz';
import { inlineGraphvizIcons, normalizeGraphvizSvgResult } from '@archinsight/graphviz';
import { makeGraphvizBackgroundsTransparent } from './diagram-svg.js';
import {
  IndexedGraph,
  executeQuery,
  renderDiagramDiffGraphvizArtifact,
  renderGraphvizArtifact,
  type GraphvizArtifact,
  type LinkProjectResult,
} from '@insight/language';

if (parentPort === null) throw new Error('Diagram Viz worker requires a parent port');

const viz = instance();

parentPort.on('message', async (message: any) => {
  try {
    let value;
    if (message.kind === 'query' || message.kind === 'select-query') {
      const linked = linkedResult(message.result);
      const result = executeQuery(linked, message.scope, message.query, message.parameters, {
        flowProjection: message.kind === 'select-query' ? 'interactions' : 'routes',
      });
      if (message.kind === 'select-query' || result.kind === 'table') value = { result };
      else {
        const artifact = renderGraphvizArtifact(linked, result.graph, message.theme);
        value = artifact.empty
          ? { result, dot: artifact.dot, empty: true }
          : { result, dot: artifact.dot, svg: await renderSvg(artifact), empty: false };
      }
    } else if (message.kind === 'graph') {
      const artifact = renderGraphvizArtifact(linkedResult(message.result), message.graph, message.theme);
      value = artifact.empty
        ? { dot: artifact.dot, empty: true }
        : { dot: artifact.dot, svg: await renderSvg(artifact), empty: false };
    } else if (message.kind === 'diff') {
      const artifact = renderDiagramDiffGraphvizArtifact(
        linkedResult(message.before),
        linkedResult(message.after),
        message.diff,
        message.theme,
      );
      value = artifact.empty
        ? { dot: artifact.dot, empty: true }
        : { dot: artifact.dot, svg: await renderSvg(artifact), empty: false };
    } else {
      value = { svg: await renderSvg({ dot: message.dot, icons: message.icons ?? [], empty: false }) };
    }
    parentPort!.postMessage({ id: message.id, value });
  } catch (cause) {
    parentPort!.postMessage({
      id: message.id,
      error: cause instanceof Error ? cause.message : String(cause),
    });
  }
});

async function renderSvg(artifact: GraphvizArtifact): Promise<string> {
  const renderer = await viz;
  const result = normalizeGraphvizSvgResult(renderer.render(artifact.dot, { format: 'svg', engine: 'dot' }));
  if (result.status === 'failure') throw new Error(result.error);
  return makeGraphvizBackgroundsTransparent(await inlineGraphvizIcons(result.svg, artifact.icons));
}

function linkedResult(value: Omit<LinkProjectResult, 'graph'> & { readonly graphSnapshot: any }): LinkProjectResult {
  const { graphSnapshot, ...plain } = value;
  return { ...plain, graph: IndexedGraph.fromSnapshot(graphSnapshot) };
}
