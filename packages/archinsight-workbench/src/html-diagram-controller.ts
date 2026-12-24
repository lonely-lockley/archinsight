import {
  BUILTIN_VIEW_DEFINITIONS,
  diagramQuickActionMetadata,
  discoverDeploymentEnvironments,
  executeQuery,
  type BuiltinDiagramView,
  type DeploymentEnvironment,
  type LinkProjectResult,
  type QueryScope,
  type RenderGraph,
} from '@insight/language/diagram-runtime';
import { DiagramQuickActionService } from './diagram-quick-action-service.js';
import {
  quickActionItems,
  type DiagramQuickActionId,
  type DiagramQuickActionItem,
  type FindPathMode,
} from './diagram-quick-actions.js';

export interface HtmlDiagramFrame {
  readonly svg: string;
  readonly scope: QueryScope;
  readonly graph?: RenderGraph;
  readonly view?: BuiltinDiagramView;
}

export interface HtmlDiagramControllerSnapshot {
  readonly frame: HtmlDiagramFrame;
  readonly findPathMode: FindPathMode;
  readonly loading: boolean;
  readonly canBack: boolean;
  readonly canClose: boolean;
}

export type HtmlDiagramControllerOutcome =
  | { readonly kind: 'ignored' }
  | { readonly kind: 'rendered' }
  | { readonly kind: 'selecting-path' }
  | {
      readonly kind: 'choose-environment';
      readonly elementId: string;
      readonly environments: readonly DeploymentEnvironment[];
    };

export interface HtmlDiagramController {
  snapshot(): HtmlDiagramControllerSnapshot;
  subscribe(listener: (snapshot: HtmlDiagramControllerSnapshot) => void): () => void;
  stableViews(): readonly typeof BUILTIN_VIEW_DEFINITIONS[number][];
  environmentsForView(view: BuiltinDiagramView): readonly DeploymentEnvironment[];
  selectView(view: BuiltinDiagramView, environment?: string): Promise<HtmlDiagramControllerOutcome>;
  quickActions(elementId: string): readonly DiagramQuickActionItem[];
  execute(action: DiagramQuickActionId, elementId: string, environment?: string): Promise<HtmlDiagramControllerOutcome>;
  selectPathTarget(elementId: string): Promise<HtmlDiagramControllerOutcome>;
  reversePath(): Promise<HtmlDiagramControllerOutcome>;
  back(): boolean;
  close(): boolean;
}

export function createHtmlDiagramController(options: {
  readonly result: LinkProjectResult;
  readonly initial: HtmlDiagramFrame;
  readonly renderGraph: (graph: RenderGraph) => Promise<string>;
}): HtmlDiagramController {
  const service = new DiagramQuickActionService(options.result);
  const quickActionMetadata = diagramQuickActionMetadata(options.result);
  const listeners = new Set<(snapshot: HtmlDiagramControllerSnapshot) => void>();
  const history: HtmlDiagramFrame[] = [];
  let frame = options.initial;
  let findPathMode: FindPathMode = { status: 'idle' };
  let loading = false;
  let generation = 0;

  const snapshot = (): HtmlDiagramControllerSnapshot => ({
    frame,
    findPathMode,
    loading,
    canBack: history.length > 0,
    canClose: history.length > 0 || findPathMode.status !== 'idle',
  });
  const publish = (): void => {
    const current = snapshot();
    for (const listener of listeners) listener(current);
  };
  const render = async (graph: RenderGraph, scope: QueryScope, view?: BuiltinDiagramView): Promise<boolean> => {
    const request = ++generation;
    loading = true;
    publish();
    try {
      const svg = await options.renderGraph(graph);
      if (request !== generation) return false;
      history.push(frame);
      frame = { svg, graph, scope, ...(view === undefined ? {} : { view }) };
      loading = false;
      publish();
      return true;
    } finally {
      if (request === generation && loading) {
        loading = false;
        publish();
      }
    }
  };
  const replaceWithView = async (
    graph: RenderGraph,
    scope: QueryScope,
    view: BuiltinDiagramView,
  ): Promise<boolean> => {
    const request = ++generation;
    loading = true;
    publish();
    try {
      const svg = await options.renderGraph(graph);
      if (request !== generation) return false;
      history.length = 0;
      findPathMode = { status: 'idle' };
      frame = { svg, graph, scope, view };
      loading = false;
      publish();
      return true;
    } finally {
      if (request === generation && loading) {
        loading = false;
        publish();
      }
    }
  };
  const rendered = (accepted: boolean): HtmlDiagramControllerOutcome => (
    accepted ? { kind: 'rendered' } : { kind: 'ignored' }
  );

  const controller: HtmlDiagramController = {
    snapshot,
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
    stableViews: () => BUILTIN_VIEW_DEFINITIONS.filter(({ lifecycle }) => lifecycle === 'stable'),
    environmentsForView(view) {
      const definition = BUILTIN_VIEW_DEFINITIONS.find(({ id }) => id === view);
      return definition?.environment === 'single-relevant'
        ? discoverDeploymentEnvironments(options.result, frame.scope)
        : [];
    },
    async selectView(view, environment) {
      const definition = BUILTIN_VIEW_DEFINITIONS.find((candidate) => candidate.id === view);
      if (definition === undefined || definition.lifecycle !== 'stable') return { kind: 'ignored' };
      if ((definition.sourceRequired && frame.scope.tab === undefined)
          || (definition.contextRequired && frame.scope.context === undefined)) {
        return { kind: 'ignored' };
      }
      const scope: QueryScope = {
        ...frame.scope,
        view,
        ...(definition.environment === 'single-relevant' && environment !== undefined ? { environment } : {}),
      };
      if (definition.environment !== 'single-relevant') delete (scope as { environment?: string }).environment;
      const result = executeQuery(options.result, scope, definition.query);
      if (result.kind !== 'graph') return { kind: 'ignored' };
      return rendered(await replaceWithView(result.graph, scope, view));
    },
    quickActions(elementId) {
      return quickActionItems(quickActionMetadata, elementId, {
        versioning: false,
        declarationNavigation: false,
      }).filter(({ id }) => id !== 'go-to-declaration' && id !== 'diff');
    },
    async execute(action, elementId, environment) {
      const metadata = service.metadata(elementId);
      if (metadata === undefined) return { kind: 'ignored' };
      if (action === 'find-path') {
        const mode = service.beginFindPath(metadata.elementId, frame.scope, frame.scope.environment);
        if (mode === undefined) return { kind: 'ignored' };
        findPathMode = mode;
        publish();
        return { kind: 'selecting-path' };
      }
      if (action === 'drill-down') {
        const prepared = service.drillDown(metadata.elementId);
        return prepared === undefined
          ? { kind: 'ignored' }
          : rendered(await render(prepared.graph, frame.scope));
      }
      if (action === 'isolate') {
        const prepared = frame.graph === undefined
          ? service.isolate(metadata.elementId, frame.scope)
          : service.isolateInGraph(metadata.elementId, frame.graph);
        return prepared === undefined
          ? { kind: 'ignored' }
          : rendered(await render(prepared.graph, frame.scope));
      }
      if (action === 'show-deployment') {
        const environments = service.deploymentEnvironments(metadata.elementId);
        if (environment === undefined && environments.length > 1) {
          return { kind: 'choose-environment', elementId: metadata.elementId, environments };
        }
        const selected = environment ?? environments[0]?.id;
        const prepared = selected === undefined ? undefined : service.deployment(metadata.elementId, selected);
        return prepared === undefined
          ? { kind: 'ignored' }
          : rendered(await render(prepared.graph, { ...frame.scope, environment: selected }));
      }
      return { kind: 'ignored' };
    },
    async selectPathTarget(elementId) {
      if (findPathMode.status !== 'selecting-target') return { kind: 'ignored' };
      const prepared = service.selectPathTarget(findPathMode, elementId, frame.scope.environment);
      if (prepared === undefined) return { kind: 'ignored' };
      findPathMode = prepared.showing;
      const accepted = await render(prepared.graph, frame.scope);
      if (!accepted) findPathMode = { status: 'idle' };
      publish();
      return rendered(accepted);
    },
    async reversePath() {
      if (findPathMode.status !== 'showing-path') return { kind: 'ignored' };
      const prepared = service.reversePath(findPathMode);
      if (prepared === undefined) return { kind: 'ignored' };
      findPathMode = prepared.showing;
      const accepted = await render(prepared.graph, frame.scope);
      if (!accepted) findPathMode = { status: 'idle' };
      publish();
      return rendered(accepted);
    },
    back() {
      const previous = history.pop();
      if (previous === undefined) return false;
      generation += 1;
      frame = previous;
      findPathMode = { status: 'idle' };
      loading = false;
      publish();
      return true;
    },
    close() {
      const baseline = history[0];
      if (baseline === undefined && findPathMode.status === 'idle') return false;
      generation += 1;
      if (baseline !== undefined) frame = baseline;
      history.length = 0;
      findPathMode = { status: 'idle' };
      loading = false;
      publish();
      return true;
    },
  };

  return controller;
}
