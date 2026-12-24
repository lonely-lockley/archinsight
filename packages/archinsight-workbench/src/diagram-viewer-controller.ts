import {
  BUILTIN_VIEW_DEFINITIONS,
  diagramQuickActionMetadata,
  discoverDeploymentEnvironments,
  executeQuery,
  type BuiltinDiagramView,
  type DeploymentEnvironment,
  type DiagramQuickActionMetadata,
  type LinkProjectResult,
  type QueryParameterValue,
  type QueryScope,
  type RenderGraph,
} from '@insight/language/diagram-viewer-runtime';
import { DiagramQuickActionCoordinator, DiagramQuickActionStack } from './diagram-quick-action-coordinator.js';
import { DiagramQuickActionService } from './diagram-quick-action-service.js';
import {
  idleDeploymentMode,
  idleFindPathMode,
  idleIsolateMode,
  quickActionItems,
  type DeploymentMode,
  type DiagramQuickActionId,
  type DiagramQuickActionItem,
  type DiagramQuickActionResultMode,
  type FindPathMode,
  type IsolateMode,
} from './diagram-quick-actions.js';

export interface DiagramViewerFrame {
  readonly svg: string;
  readonly scope: QueryScope;
  readonly graph?: RenderGraph;
  readonly view?: BuiltinDiagramView;
}

export interface DiagramViewerSnapshot {
  readonly frame: DiagramViewerFrame;
  readonly findPathMode: FindPathMode;
  readonly isolateMode: IsolateMode;
  readonly deploymentMode: DeploymentMode;
  readonly loading: boolean;
  readonly canBack: boolean;
  readonly canClose: boolean;
}

export type DiagramViewerOutcome =
  | { readonly kind: 'ignored' }
  | { readonly kind: 'rendered' }
  | { readonly kind: 'selecting-path' }
  | {
      readonly kind: 'choose-environment';
      readonly elementId: string;
      readonly environments: readonly DeploymentEnvironment[];
    };

export interface DiagramViewerController {
  snapshot(): DiagramViewerSnapshot;
  subscribe(listener: (snapshot: DiagramViewerSnapshot) => void): () => void;
  quickActionMetadata(): DiagramQuickActionMetadata;
  stableViews(): readonly typeof BUILTIN_VIEW_DEFINITIONS[number][];
  environmentsForView(view: BuiltinDiagramView): readonly DeploymentEnvironment[];
  selectView(view: BuiltinDiagramView, environment?: string): Promise<DiagramViewerOutcome>;
  selectQuery(query: string, parameters?: Readonly<Record<string, QueryParameterValue>>): Promise<DiagramViewerOutcome>;
  quickActions(elementId: string): readonly DiagramQuickActionItem[];
  execute(action: DiagramQuickActionId, elementId: string, environment?: string): Promise<DiagramViewerOutcome>;
  selectPathTarget(elementId: string): Promise<DiagramViewerOutcome>;
  reversePath(): Promise<DiagramViewerOutcome>;
  cancelFindPath(): boolean;
  cancelRender(): void;
  back(): boolean;
  close(): boolean;
}

export function createDiagramViewerController(options: {
  readonly result: LinkProjectResult;
  readonly initial: DiagramViewerFrame;
  readonly renderGraph: (graph: RenderGraph) => Promise<string>;
  readonly declarationNavigation?: boolean;
  readonly versioning?: boolean;
}): DiagramViewerController {
  const service = new DiagramQuickActionService(options.result);
  const metadata = diagramQuickActionMetadata(options.result);
  const lifecycle = new DiagramQuickActionCoordinator();
  const stack = new DiagramQuickActionStack<DiagramViewerFrame, RenderGraph>();
  const listeners = new Set<(snapshot: DiagramViewerSnapshot) => void>();
  let frame = options.initial;
  let loading = false;

  const setResultMode = (mode: DiagramQuickActionResultMode | undefined): void => {
    lifecycle.setFindPathMode(mode?.status === 'showing-path' ? mode : idleFindPathMode);
    lifecycle.setIsolateMode(
      mode?.status === 'showing-isolate' || mode?.status === 'showing-drill-down'
        ? mode
        : idleIsolateMode,
    );
    lifecycle.setDeploymentMode(mode?.status === 'showing-deployment' ? mode : idleDeploymentMode);
  };
  const snapshot = (): DiagramViewerSnapshot => ({
    frame,
    findPathMode: lifecycle.findPathMode(),
    isolateMode: lifecycle.isolateMode(),
    deploymentMode: lifecycle.deploymentMode(),
    loading,
    canBack: stack.depth() > 0,
    canClose: stack.depth() > 0 || lifecycle.findPathMode().status !== 'idle',
  });
  const publish = (): void => {
    const current = snapshot();
    for (const listener of listeners) listener(current);
  };
  const render = async (graph: RenderGraph): Promise<string | undefined> => {
    const request = lifecycle.nextGeneration();
    loading = true;
    publish();
    try {
      const svg = await options.renderGraph(graph);
      return lifecycle.isCurrent(request) ? svg : undefined;
    } finally {
      if (lifecycle.isCurrent(request)) {
        loading = false;
        publish();
      }
    }
  };
  const showResult = async (
    graph: RenderGraph,
    mode: DiagramQuickActionResultMode,
    scope = frame.scope,
  ): Promise<boolean> => {
    const svg = await render(graph);
    if (svg === undefined) return false;
    stack.push({ mode, snapshot: frame, projection: graph });
    frame = { svg, graph, scope };
    setResultMode(mode);
    publish();
    return true;
  };
  const replaceWithView = async (
    graph: RenderGraph,
    scope: QueryScope,
    view: BuiltinDiagramView,
  ): Promise<boolean> => {
    const svg = await render(graph);
    if (svg === undefined) return false;
    stack.clearFrames();
    setResultMode(undefined);
    frame = { svg, graph, scope, view };
    publish();
    return true;
  };
  const replaceWithQuery = async (graph: RenderGraph, scope: QueryScope): Promise<boolean> => {
    const svg = await render(graph);
    if (svg === undefined) return false;
    stack.clearFrames();
    setResultMode(undefined);
    frame = { svg, graph, scope };
    publish();
    return true;
  };
  const outcome = (accepted: boolean): DiagramViewerOutcome => (
    accepted ? { kind: 'rendered' } : { kind: 'ignored' }
  );

  const controller: DiagramViewerController = {
    snapshot,
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
    quickActionMetadata: () => metadata,
    stableViews: () => BUILTIN_VIEW_DEFINITIONS.filter(({ lifecycle: state }) => state === 'stable'),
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
      return outcome(await replaceWithView(result.graph, scope, view));
    },
    async selectQuery(query, parameters = {}) {
      try {
        const result = executeQuery(options.result, frame.scope, query, parameters);
        if (result.kind !== 'graph') return { kind: 'ignored' };
        return outcome(await replaceWithQuery(result.graph, frame.scope));
      } catch {
        return { kind: 'ignored' };
      }
    },
    quickActions(elementId) {
      return quickActionItems(metadata, elementId, {
        versioning: options.versioning ?? false,
        declarationNavigation: options.declarationNavigation ?? true,
      }).filter(({ id }) => (options.declarationNavigation ?? true) || id !== 'go-to-declaration');
    },
    async execute(action, elementId, environment) {
      const element = service.metadata(elementId);
      if (element === undefined) return { kind: 'ignored' };
      if (action === 'find-path') {
        const mode = service.beginFindPath(element.elementId, frame.scope, frame.scope.environment);
        if (mode === undefined) return { kind: 'ignored' };
        lifecycle.setFindPathMode(mode);
        lifecycle.setIsolateMode(idleIsolateMode);
        lifecycle.setDeploymentMode(idleDeploymentMode);
        publish();
        return { kind: 'selecting-path' };
      }
      if (action === 'drill-down') {
        const prepared = service.drillDown(element.elementId);
        return prepared === undefined
          ? { kind: 'ignored' }
          : outcome(await showResult(prepared.graph, prepared.mode));
      }
      if (action === 'isolate') {
        const current = stack.currentProjection();
        const prepared = current === undefined
          ? service.isolate(element.elementId, frame.scope)
          : service.isolateInGraph(element.elementId, current);
        return prepared === undefined
          ? { kind: 'ignored' }
          : outcome(await showResult(prepared.graph, prepared.mode));
      }
      if (action === 'show-deployment') {
        const environments = service.deploymentEnvironments(element.elementId);
        if (environment === undefined && environments.length > 1) {
          return { kind: 'choose-environment', elementId: element.elementId, environments };
        }
        const selected = environment ?? environments[0]?.id;
        const prepared = selected === undefined ? undefined : service.deployment(element.elementId, selected);
        return prepared === undefined
          ? { kind: 'ignored' }
          : outcome(await showResult(prepared.graph, prepared.mode, { ...frame.scope, environment: selected }));
      }
      return { kind: 'ignored' };
    },
    async selectPathTarget(elementId) {
      const current = lifecycle.findPathMode();
      if (current.status !== 'selecting-target') return { kind: 'ignored' };
      const prepared = service.selectPathTarget(current, elementId, frame.scope.environment);
      if (prepared === undefined) return { kind: 'ignored' };
      return outcome(await showResult(prepared.graph, prepared.showing));
    },
    async reversePath() {
      const current = lifecycle.findPathMode();
      if (current.status !== 'showing-path') return { kind: 'ignored' };
      const prepared = service.reversePath(current);
      if (prepared === undefined) return { kind: 'ignored' };
      const previous = stack.pop();
      if (previous === undefined) return { kind: 'ignored' };
      frame = previous.snapshot;
      setResultMode(previous.mode);
      return outcome(await showResult(prepared.graph, prepared.showing));
    },
    cancelFindPath() {
      const current = lifecycle.findPathMode();
      if (current.status !== 'selecting-target' && current.status !== 'resolving-path') return false;
      lifecycle.setFindPathMode(idleFindPathMode);
      lifecycle.invalidate();
      loading = false;
      publish();
      return true;
    },
    cancelRender() {
      lifecycle.invalidate();
      loading = false;
      publish();
    },
    back() {
      const previous = stack.pop();
      if (previous === undefined) return controller.cancelFindPath();
      lifecycle.invalidate();
      loading = false;
      frame = previous.snapshot;
      setResultMode(previous.mode);
      publish();
      return true;
    },
    close() {
      const baseline = stack.clear();
      if (baseline === undefined && lifecycle.findPathMode().status === 'idle') return false;
      lifecycle.invalidate();
      loading = false;
      if (baseline !== undefined) frame = baseline;
      setResultMode(undefined);
      publish();
      return true;
    },
  };

  return controller;
}
