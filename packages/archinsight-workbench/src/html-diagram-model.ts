import {
  IndexedGraph,
  type IndexedGraphSnapshot,
  type LinkProjectResult,
  type QueryScope,
} from '@insight/language/indexed-graph-runtime';

export interface HtmlDiagramModel {
  readonly result: Omit<LinkProjectResult, 'graph'> & { readonly graph: IndexedGraphSnapshot };
  readonly scope: QueryScope;
}

export function portableHtmlDiagramModel(
  result: LinkProjectResult,
  scope: QueryScope,
): HtmlDiagramModel {
  return {
    result: { ...result, graph: result.graph.snapshot() },
    scope: { ...scope },
  };
}

export function hydrateHtmlDiagramModel(model: HtmlDiagramModel): {
  readonly result: LinkProjectResult;
  readonly scope: QueryScope;
} {
  return {
    result: { ...model.result, graph: IndexedGraph.fromSnapshot(model.result.graph) },
    scope: { ...model.scope },
  };
}
