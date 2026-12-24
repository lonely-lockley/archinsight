import { instance, type Viz } from '@viz-js/viz';
import {
  flowSequenceDiagram,
  parseRenderIdentity,
  renderGraphvizArtifact,
  type BuiltinDiagramView,
  type DeploymentEnvironment,
  type FlowSequenceDiagram,
  type RenderGraph,
} from '@insight/language/diagram-runtime';
import { parseFlowClassToken } from '@insight/language/flow-render-identity';
import { createFlowPlaybackController, resolveFlowPlaybackPath, type FlowPlaybackController } from './flow-playback';
import { createFlowSequenceRenderer } from './flow-sequence-renderer';
import {
  createHtmlDiagramController,
  type HtmlDiagramController,
  type HtmlDiagramControllerSnapshot,
} from './html-diagram-controller';
import { hydrateHtmlDiagramModel, type HtmlDiagramModel } from './html-diagram-model';
import { quickActionRadialOffsets, type DiagramQuickActionId } from './diagram-quick-actions';
import { sanitizeSvg } from './svg-sanitizer';

type BundledFlow = {
  readonly diagram: FlowSequenceDiagram;
  readonly svg: string;
};

type HtmlBundlePayload = {
  readonly schemaVersion: 'archinsight-html-bundle.v1';
  readonly title: string;
  readonly theme: 'light' | 'dark';
  readonly diagram: {
    readonly kind: 'graph' | 'flow-sequence';
    readonly svg: string;
    readonly activeFlowId?: string;
  };
  readonly flows: readonly BundledFlow[];
  readonly iconAssets: Readonly<Record<string, string>>;
  readonly model?: HtmlDiagramModel;
};

const payloadNode = document.getElementById('archinsight-bundle-payload');
if (payloadNode === null) throw new Error('Archinsight HTML bundle payload is missing');
const payload = JSON.parse(payloadNode.textContent ?? '') as HtmlBundlePayload;
if (payload.schemaVersion !== 'archinsight-html-bundle.v1') {
  throw new Error(`Unsupported Archinsight HTML bundle schema '${String(payload.schemaVersion)}'`);
}

const viewport = requiredElement<HTMLElement>('archinsight-viewport');
const canvas = requiredElement<HTMLElement>('archinsight-canvas');
const diagramHost = requiredElement<HTMLElement>('archinsight-diagram');
const viewControls = requiredElement<HTMLElement>('archinsight-view-controls');
const flowPicker = requiredElement<HTMLElement>('archinsight-flow-picker');
const flowSearch = requiredElement<HTMLInputElement>('archinsight-flow-search');
const flowList = requiredElement<HTMLElement>('archinsight-flow-list');
const playback = requiredElement<HTMLElement>('archinsight-playback');
const playbackTitle = requiredElement<HTMLElement>('archinsight-playback-title');
const sequenceBack = requiredElement<HTMLButtonElement>('archinsight-sequence-back');
const quickActionsOverlay = requiredElement<HTMLElement>('archinsight-quick-actions');
const quickActionState = requiredElement<HTMLElement>('archinsight-quick-action-state');
const quickActionStatus = requiredElement<HTMLElement>('archinsight-quick-action-status');
const environmentPicker = requiredElement<HTMLElement>('archinsight-environment-picker');
const loadingOverlay = requiredElement<HTMLElement>('archinsight-loading');
const titleNode = requiredElement<HTMLElement>('archinsight-title');
const bundledFlowById = new Map(payload.flows.map((flow) => [flow.diagram.id, flow]));
const hydratedModel = payload.model === undefined ? undefined : hydrateHtmlDiagramModel(payload.model);

let vizPromise: Promise<Viz> | undefined;
let flowRendererPromise: ReturnType<typeof createFlowSequenceRenderer> | undefined;
let diagramController: HtmlDiagramController | undefined;
let lastControllerSvg: string | undefined;
let scale = 1;
let translateX = 0;
let translateY = 0;
let fitMode = true;
let dragging = false;
let dragPointerId = -1;
let dragOriginX = 0;
let dragOriginY = 0;
let dragTranslateX = 0;
let dragTranslateY = 0;
let playbackController: FlowPlaybackController | undefined;
let selectedFlowId: string | undefined;
let sequenceStack: string[] = [];
let displayedKind: 'graph' | 'flow-sequence' = payload.diagram.kind;
let closeEnvironmentPicker: (() => void) | undefined;

renderInitialDiagram();
wireControls();
wireViewport();
initializeModelController();
new ResizeObserver(() => {
  if (fitMode) fitDiagram();
}).observe(viewport);

function initializeModelController(): void {
  if (hydratedModel === undefined || payload.diagram.kind !== 'graph') return;
  const activeView = typeof hydratedModel.scope.view === 'string'
    ? hydratedModel.scope.view as BuiltinDiagramView
    : undefined;
  diagramController = createHtmlDiagramController({
    result: hydratedModel.result,
    initial: {
      svg: payload.diagram.svg,
      scope: hydratedModel.scope,
      ...(activeView === undefined ? {} : { view: activeView }),
    },
    renderGraph: renderModelGraph,
  });
  renderViewControls(diagramController);
  lastControllerSvg = payload.diagram.svg;
  diagramController.subscribe(syncDiagramController);
  registerQuickActionTriggers();
}

function renderInitialDiagram(): void {
  if (payload.diagram.kind === 'flow-sequence' && payload.diagram.activeFlowId !== undefined) {
    renderSvg(payload.diagram.svg, 'flow-sequence', payload.diagram.activeFlowId);
    return;
  }
  renderSvg(payload.diagram.svg, 'graph');
}

function wireControls(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-viewer-action]')) {
    button.addEventListener('click', () => {
      switch (button.dataset.viewerAction) {
        case 'zoom-in': zoomAt(1.2, viewport.clientWidth / 2, viewport.clientHeight / 2); break;
        case 'zoom-out': zoomAt(1 / 1.2, viewport.clientWidth / 2, viewport.clientHeight / 2); break;
        case 'fit': fitDiagram(); break;
        case 'reset': resetDiagram(); break;
        case 'flow-previous': playbackController?.previous(); syncPlaybackState(); break;
        case 'flow-toggle': playbackController?.toggle(); syncPlaybackState(); break;
        case 'flow-next': playbackController?.next(); syncPlaybackState(); break;
        case 'flow-sequence': if (selectedFlowId !== undefined) void showSequence(selectedFlowId, true); break;
        case 'flow-close': closePlayback(); break;
        case 'picker-close': closeFlowPicker(); break;
        case 'quick-reverse': void diagramController?.reversePath(); break;
        case 'quick-back': diagramController?.back(); break;
        case 'quick-close': diagramController?.close(); break;
      }
    });
  }
  flowSearch.addEventListener('input', renderFlowPickerList);
  sequenceBack.addEventListener('click', navigateSequenceBack);
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    closeQuickActionMenu();
    closeEnvironmentPicker?.();
  });
}

function wireViewport(): void {
  viewport.addEventListener('wheel', (event) => {
    event.preventDefault();
    const bounds = viewport.getBoundingClientRect();
    zoomAt(Math.exp(-event.deltaY * .0015), event.clientX - bounds.left, event.clientY - bounds.top);
  }, { passive: false });
  viewport.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || interactiveTarget(event.target)) return;
    dragging = true;
    fitMode = false;
    dragPointerId = event.pointerId;
    dragOriginX = event.clientX;
    dragOriginY = event.clientY;
    dragTranslateX = translateX;
    dragTranslateY = translateY;
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-panning');
  });
  viewport.addEventListener('pointermove', (event) => {
    if (!dragging || event.pointerId !== dragPointerId) return;
    translateX = dragTranslateX + event.clientX - dragOriginX;
    translateY = dragTranslateY + event.clientY - dragOriginY;
    applyTransform();
  });
  const endDrag = (event: PointerEvent): void => {
    if (!dragging || event.pointerId !== dragPointerId) return;
    dragging = false;
    viewport.classList.remove('is-panning');
    if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
  };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);
}

function renderSvg(svg: string, kind: 'graph' | 'flow-sequence', flowId?: string): void {
  closePlayback();
  closeFlowPicker();
  closeQuickActionMenu();
  closeEnvironmentPicker?.();
  displayedKind = kind;
  diagramHost.innerHTML = svg;
  diagramHost.dataset.kind = kind;
  if (flowId === undefined) diagramHost.removeAttribute('data-flow-id');
  else diagramHost.dataset.flowId = flowId;
  const root = diagramHost.querySelector<SVGSVGElement>('svg');
  if (root !== null) normalizeSvgSize(root);
  registerEdgeInteractionTargets();
  registerQuickActionTriggers();
  wireSequenceReferences();
  viewControls.hidden = kind !== 'graph' || diagramController === undefined;
  sequenceBack.hidden = kind !== 'flow-sequence' || sequenceStack.length === 0;
  requestAnimationFrame(fitDiagram);
}

function normalizeSvgSize(svg: SVGSVGElement): void {
  const dimensions = svgDimensions(svg);
  svg.style.width = `${dimensions.width}px`;
  svg.style.height = `${dimensions.height}px`;
}

function registerEdgeInteractionTargets(): void {
  for (const edge of diagramHost.querySelectorAll<SVGGElement>('g.edge')) {
    for (const path of edge.querySelectorAll<SVGPathElement>('path:not(.archinsight-edge-hit-target)')) {
      const hitTarget = path.cloneNode(false) as SVGPathElement;
      hitTarget.removeAttribute('id');
      hitTarget.removeAttribute('marker-start');
      hitTarget.removeAttribute('marker-mid');
      hitTarget.removeAttribute('marker-end');
      const strokeWidth = Number.parseFloat(path.getAttribute('stroke-width') ?? '1');
      hitTarget.setAttribute('class', 'archinsight-edge-hit-target');
      hitTarget.setAttribute('fill', 'none');
      hitTarget.setAttribute('stroke', 'transparent');
      hitTarget.setAttribute('stroke-dasharray', 'none');
      hitTarget.setAttribute('stroke-width', String((Number.isFinite(strokeWidth) ? strokeWidth : 1) + 6));
      hitTarget.setAttribute('pointer-events', 'stroke');
      hitTarget.setAttribute('vector-effect', 'non-scaling-stroke');
      path.before(hitTarget);
    }
  }
  diagramHost.removeEventListener('click', handleDiagramClick);
  diagramHost.addEventListener('click', handleDiagramClick);
}

function handleDiagramClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : undefined;
  if (target === undefined || target.closest('[data-diagram-quick-actions]') !== null) return;
  const selectable = target.closest<SVGGElement>('g.edge, g.node, g.cluster, g.flow-sequence-participant');
  if (displayedKind === 'graph' && selectable?.classList.contains('edge') === true) {
    const flowIds = edgeFlowIds(selectable);
    if (flowIds.length > 0) {
      event.preventDefault();
      openFlowPicker(flowIds);
    }
    return;
  }
  const declaration = target.closest('a')?.getAttribute('href');
  if (declaration?.startsWith('insight://goto?') === true) {
    event.preventDefault();
    return;
  }
  const controller = diagramController;
  const node = target.closest<SVGGElement>('g.node[id]');
  if (displayedKind === 'graph' && controller?.snapshot().findPathMode.status === 'selecting-target' && node !== null) {
    const elementId = parseRenderIdentity(node.id)?.provenance[0];
    if (elementId !== undefined) {
      event.preventDefault();
      void controller.selectPathTarget(elementId);
    }
  }
}

function registerQuickActionTriggers(): void {
  if (displayedKind !== 'graph' || diagramController === undefined) return;
  for (const group of diagramHost.querySelectorAll<SVGGElement>('g[id]')) {
    const identity = parseRenderIdentity(group.id);
    if (identity?.kind !== 'node') continue;
    const elementId = identity.provenance[0];
    if (elementId === undefined || diagramController.quickActions(elementId).length === 0) continue;
    let box: DOMRect;
    try { box = group.getBBox(); } catch { continue; }
    if (box.width <= 0 || box.height <= 0) continue;
    const host = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
    host.classList.add('archinsight-quick-action-host');
    host.setAttribute('data-diagram-quick-action-host', '');
    host.setAttribute('x', String(box.x + box.width - 16));
    host.setAttribute('y', String(box.y));
    host.setAttribute('width', '16');
    host.setAttribute('height', '16');
    const button = document.createElement('button');
    button.className = 'archinsight-quick-action-trigger';
    button.type = 'button';
    button.textContent = '✣';
    button.setAttribute('aria-label', 'Quick actions');
    button.setAttribute('data-diagram-quick-actions', '');
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openQuickActionMenu(elementId, button);
    });
    host.append(button);
    group.append(host);
  }
  syncPathSourceTriggers();
}

function syncPathSourceTriggers(): void {
  const mode = diagramController?.snapshot().findPathMode;
  for (const button of diagramHost.querySelectorAll<HTMLButtonElement>('.archinsight-quick-action-trigger')) {
    const group = button.closest<SVGGElement>('g[id]');
    const elementId = group === null ? undefined : parseRenderIdentity(group.id)?.provenance[0];
    button.classList.toggle('source', mode?.status !== 'idle' && elementId !== undefined && elementId === mode.sourceId);
  }
}

function openQuickActionMenu(elementId: string, trigger: HTMLButtonElement): void {
  const controller = diagramController;
  if (controller === undefined) return;
  const items = controller.quickActions(elementId);
  if (items.length === 0) return;
  closeQuickActionMenu();
  const triggerBounds = trigger.getBoundingClientRect();
  const anchor = { x: triggerBounds.left + triggerBounds.width / 2, y: triggerBounds.top + triggerBounds.height / 2 };
  const offsets = quickActionRadialOffsets(items.length, anchor, {
    left: 0,
    top: 0,
    right: window.innerWidth,
    bottom: window.innerHeight,
  });
  const menu = document.createElement('div');
  menu.className = 'radial-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Quick actions');
  menu.setAttribute('data-diagram-quick-actions', '');
  menu.style.left = `${anchor.x}px`;
  menu.style.top = `${anchor.y}px`;
  items.forEach((item, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'radial-item';
    button.setAttribute('role', 'menuitem');
    button.setAttribute('aria-disabled', String(!item.enabled));
    button.setAttribute('aria-label', item.enabled || item.disabledReason === undefined
      ? item.label
      : `${item.label}: ${item.disabledReason}`);
    button.style.marginLeft = `${offsets[index]?.x ?? 0}px`;
    button.style.marginTop = `${offsets[index]?.y ?? 0}px`;
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = item.icon;
    const label = document.createElement('span');
    label.className = 'radial-label';
    label.textContent = button.getAttribute('aria-label');
    button.append(icon, label);
    if (item.enabled) button.addEventListener('click', () => void executeQuickAction(item.id, elementId));
    menu.append(button);
  });
  quickActionsOverlay.replaceChildren(menu);
  quickActionsOverlay.hidden = false;
}

function closeQuickActionMenu(): void {
  quickActionsOverlay.hidden = true;
  quickActionsOverlay.replaceChildren();
}

async function executeQuickAction(action: DiagramQuickActionId, elementId: string, environment?: string): Promise<void> {
  closeQuickActionMenu();
  try {
    const outcome = await diagramController?.execute(action, elementId, environment);
    if (outcome?.kind === 'choose-environment') {
      openEnvironmentList(outcome.environments, undefined, (selected) => executeQuickAction(action, outcome.elementId, selected));
    }
  } catch (error) {
    showRuntimeError(error);
  }
}

function syncDiagramController(snapshot: HtmlDiagramControllerSnapshot): void {
  loadingOverlay.hidden = !snapshot.loading;
  if (snapshot.frame.svg !== lastControllerSvg && displayedKind === 'graph') {
    lastControllerSvg = snapshot.frame.svg;
    renderSvg(snapshot.frame.svg, 'graph');
  }
  syncViewControls(snapshot);
  syncPathSourceTriggers();
  const back = document.querySelector<HTMLButtonElement>('[data-viewer-action="quick-back"]');
  const close = document.querySelector<HTMLButtonElement>('[data-viewer-action="quick-close"]');
  const reverse = document.querySelector<HTMLButtonElement>('[data-viewer-action="quick-reverse"]');
  if (back !== null) back.hidden = !snapshot.canBack;
  if (close !== null) close.hidden = !snapshot.canClose;
  if (reverse !== null) reverse.hidden = snapshot.findPathMode.status !== 'showing-path';
  quickActionState.hidden = !snapshot.canClose && !snapshot.loading;
  quickActionStatus.textContent = snapshot.findPathMode.status === 'selecting-target'
    ? 'Select path target'
    : snapshot.loading
      ? 'Rendering…'
      : snapshot.findPathMode.status === 'showing-path'
        ? 'Path'
        : '';
}

function renderViewControls(controller: HtmlDiagramController): void {
  viewControls.replaceChildren();
  for (const definition of controller.stableViews()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = definition.shortLabel;
    button.dataset.diagramView = definition.id;
    button.setAttribute('aria-label', `${definition.label} view`);
    button.title = definition.label;
    const scope = controller.snapshot().frame.scope;
    button.disabled = (definition.sourceRequired && scope.tab === undefined)
      || (definition.contextRequired && scope.context === undefined);
    button.addEventListener('click', () => {
      if (definition.environment !== 'single-relevant') {
        void selectDiagramView(definition.id);
        return;
      }
      const environments = controller.environmentsForView(definition.id);
      if (environments.length <= 1) {
        void selectDiagramView(definition.id, environments[0]?.id);
        return;
      }
      openEnvironmentList(environments, controller.snapshot().frame.scope.environment, (environment) => (
        selectDiagramView(definition.id, environment)
      ));
    });
    viewControls.append(button);
  }
  viewControls.hidden = displayedKind !== 'graph';
}

async function selectDiagramView(view: BuiltinDiagramView, environment?: string): Promise<void> {
  closeEnvironmentPicker?.();
  try {
    await diagramController?.selectView(view, environment);
  } catch (error) {
    showRuntimeError(error);
  }
}

function syncViewControls(snapshot: HtmlDiagramControllerSnapshot): void {
  for (const button of viewControls.querySelectorAll<HTMLButtonElement>('[data-diagram-view]')) {
    button.classList.toggle('active-mode', button.dataset.diagramView === snapshot.frame.view);
  }
}

function openEnvironmentList(
  environments: readonly DeploymentEnvironment[],
  selected: string | undefined,
  onSelect: (environment: string) => Promise<unknown> | unknown,
): void {
  closeEnvironmentPicker?.();
  const render = (filter = ''): void => {
    environmentPicker.replaceChildren();
    if (environments.length > 1) {
      const input = document.createElement('input');
      input.type = 'search';
      input.placeholder = 'Filter environments';
      input.setAttribute('aria-label', 'Filter environments');
      input.value = filter;
      input.addEventListener('input', () => render(input.value));
      environmentPicker.append(input);
      requestAnimationFrame(() => input.focus());
    }
    const options = document.createElement('div');
    options.className = 'environment-options';
    const normalized = filter.trim().toLocaleLowerCase();
    for (const environment of environments.filter((candidate) => normalized.length === 0
      || candidate.id.toLocaleLowerCase().includes(normalized)
      || candidate.name?.toLocaleLowerCase().includes(normalized) === true)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'environment-option';
      button.classList.toggle('selected', environment.id === selected);
      const id = document.createElement('span');
      id.textContent = environment.id;
      button.append(id);
      if (environment.name !== undefined && environment.name !== environment.id) {
        const name = document.createElement('small');
        name.textContent = environment.name;
        button.append(name);
      }
      button.addEventListener('click', () => {
        closeEnvironmentPicker?.();
        void onSelect(environment.id);
      });
      options.append(button);
    }
    environmentPicker.append(options);
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => closeEnvironmentPicker?.());
    environmentPicker.append(cancel);
  };
  closeEnvironmentPicker = () => {
    environmentPicker.hidden = true;
    environmentPicker.replaceChildren();
    closeEnvironmentPicker = undefined;
  };
  environmentPicker.hidden = false;
  render();
}

async function renderModelGraph(graph: RenderGraph): Promise<string> {
  if (hydratedModel === undefined) throw new Error('The exported diagram has no linked model');
  const artifact = renderGraphvizArtifact(hydratedModel.result, graph, payload.theme);
  if (artifact.empty) throw new Error('The selected view is empty');
  vizPromise ??= instance();
  const viz = await vizPromise;
  const rendered = viz.render(artifact.dot, { format: 'svg', engine: 'dot' });
  if (rendered.status === 'failure') {
    throw new Error(rendered.errors.map(({ message }) => message).filter(Boolean).join('\n') || 'Graphviz render failed');
  }
  const svg = rendered.output.replace(/<title>[\s\S]*?<\/title>/g, '');
  const withIcons = inlineBundledGraphvizIcons(svg, artifact.icons, payload.iconAssets);
  const safe = sanitizeSvg(withIcons);
  if (safe === undefined) throw new Error('The rendered diagram is unsafe');
  return safe;
}

function inlineBundledGraphvizIcons(
  svg: string,
  placements: readonly { readonly slotId: string; readonly iconId: string; readonly color: string }[],
  assets: Readonly<Record<string, string>>,
): string {
  if (placements.length === 0) return svg;
  const placementsBySlot = new Map(placements.map((placement) => [placement.slotId, placement]));
  const found = new Set<string>();
  const result = svg.replace(
    /<g\b[^>]*><a\b[^>]*(?:xlink:href|href)="#([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/g>/g,
    (match, slotId: string, content: string) => {
      const placement = placementsBySlot.get(slotId);
      if (placement === undefined) return match;
      const asset = assets[placement.iconId];
      if (asset === undefined) throw new Error(`Technology icon '${placement.iconId}' is missing from the HTML bundle`);
      found.add(slotId);
      return inlineBundledIcon(placement, asset, content);
    },
  );
  const missing = placements.find(({ slotId }) => !found.has(slotId));
  if (missing !== undefined) throw new Error(`Graphviz icon slot '${missing.slotId}' is missing`);
  return result;
}

function inlineBundledIcon(
  placement: { readonly slotId: string; readonly color: string },
  asset: string,
  content: string,
): string {
  const points = /<polygon\b[^>]*\bpoints="([^"]+)"[^>]*\/>/.exec(content)?.[1];
  const bounds = iconPolygonBounds(points);
  if (bounds === undefined) throw new Error(`Graphviz icon slot '${placement.slotId}' has no geometry`);
  const padding = Math.min(4, bounds.width / 5, bounds.height / 5);
  const color = escapeXml(placement.color);
  const nested = asset.replaceAll('currentColor', color).replace(/<svg\b([^>]*)>/i, (_root, attributes: string) => {
    const cleaned = attributes.replace(/\s(?:x|y|width|height|color|preserveAspectRatio|pointer-events)="[^"]*"/gi, '');
    return `<svg${cleaned} x="${rounded(bounds.x + padding)}" y="${rounded(bounds.y + padding)}" width="${rounded(bounds.width - padding * 2)}" height="${rounded(bounds.height - padding * 2)}" preserveAspectRatio="xMidYMid meet" pointer-events="none">`;
  });
  return `<g id="${escapeXml(placement.slotId)}" class="technology-icon" pointer-events="none">${nested}</g>`;
}

function iconPolygonBounds(points: string | undefined): { x: number; y: number; width: number; height: number } | undefined {
  if (points === undefined) return undefined;
  const coordinates = points.trim().split(/\s+/).map((pair) => pair.split(',').map(Number));
  if (coordinates.length < 3 || coordinates.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return undefined;
  const xs = coordinates.map(([x]) => x!);
  const ys = coordinates.map(([, y]) => y!);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(...xs) - x;
  const height = Math.max(...ys) - y;
  return width <= 0 || height <= 0 ? undefined : { x, y, width, height };
}

function rounded(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function showRuntimeError(error: unknown): void {
  loadingOverlay.hidden = true;
  quickActionStatus.textContent = error instanceof Error ? error.message : String(error);
  quickActionState.hidden = false;
}

function edgeFlowIds(element: Element): readonly string[] {
  return [...new Set(Array.from(element.classList, parseFlowClassToken)
    .filter((flowId): flowId is string => flowId !== undefined && flowDiagram(flowId) !== undefined))];
}

function flowDiagram(flowId: string): FlowSequenceDiagram | undefined {
  return bundledFlowById.get(flowId)?.diagram
    ?? (hydratedModel === undefined ? undefined : flowSequenceDiagram(hydratedModel.result, flowId));
}

function openFlowPicker(flowIds: readonly string[]): void {
  flowPicker.dataset.flowIds = JSON.stringify(flowIds);
  flowSearch.value = '';
  flowPicker.hidden = false;
  renderFlowPickerList();
  flowSearch.focus();
}

function renderFlowPickerList(): void {
  const query = flowSearch.value.trim().toLocaleLowerCase();
  const ids = JSON.parse(flowPicker.dataset.flowIds ?? '[]') as string[];
  flowList.replaceChildren();
  for (const id of ids) {
    const flow = flowDiagram(id);
    if (flow === undefined) continue;
    const name = flow.title || id;
    const description = flow.description ?? '';
    if (query.length > 0 && !`${id}\n${name}\n${description}`.toLocaleLowerCase().includes(query)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'flow-option';
    const heading = document.createElement('strong');
    heading.textContent = name;
    const detail = document.createElement('small');
    detail.textContent = description.length === 0 ? id : `${id} · ${description}`;
    button.append(heading, detail);
    button.addEventListener('click', () => {
      closeFlowPicker();
      selectFlow(id);
    });
    flowList.append(button);
  }
  if (flowList.childElementCount === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-message';
    empty.textContent = 'No matching flows';
    flowList.append(empty);
  }
}

function closeFlowPicker(): void {
  flowPicker.hidden = true;
  flowPicker.removeAttribute('data-flow-ids');
}

function selectFlow(flowId: string): void {
  const flow = flowDiagram(flowId);
  if (flow === undefined) return;
  playbackController?.close();
  selectedFlowId = flowId;
  playbackController = createFlowPlaybackController(resolveFlowPlaybackPath(diagramHost, flowId, flow.steps));
  playbackTitle.textContent = flow.title || flowId;
  playback.hidden = false;
  syncPlaybackState();
}

function closePlayback(): void {
  playbackController?.close();
  playbackController = undefined;
  selectedFlowId = undefined;
  playback.hidden = true;
}

function syncPlaybackState(): void {
  const toggle = document.querySelector<HTMLButtonElement>('[data-viewer-action="flow-toggle"]');
  if (toggle === null || playbackController === undefined) return;
  const playing = playbackController.snapshot().status === 'playing';
  toggle.textContent = playing ? 'Pause' : 'Play';
  toggle.setAttribute('aria-label', playing ? 'Pause flow' : 'Play flow');
}

async function bundledFlow(flowId: string): Promise<BundledFlow | undefined> {
  const existing = bundledFlowById.get(flowId);
  if (existing !== undefined) return existing;
  const diagram = flowDiagram(flowId);
  if (diagram === undefined) return undefined;
  flowRendererPromise ??= createFlowSequenceRenderer({ theme: payload.theme });
  const renderer = await flowRendererPromise;
  const rendered = await renderer.render({ diagram, renderId: `html-flow-${flowId}` });
  const svg = sanitizeSvg(rendered.svg, { generatedStyles: true });
  if (svg === undefined) throw new Error('The rendered flow diagram is unsafe');
  const flow = { diagram, svg };
  bundledFlowById.set(flowId, flow);
  return flow;
}

async function showSequence(flowId: string, push: boolean): Promise<void> {
  const flow = await bundledFlow(flowId);
  if (flow === undefined) return;
  if (push && displayedKind === 'flow-sequence') {
    const current = diagramHost.dataset.flowId;
    if (current !== undefined) sequenceStack.push(current);
  } else if (push && payload.diagram.kind === 'graph') {
    sequenceStack.push('__graph__');
  }
  renderSvg(flow.svg, 'flow-sequence', flowId);
  titleNode.textContent = flow.diagram.title || flowId;
  sequenceBack.hidden = sequenceStack.length === 0;
}

function wireSequenceReferences(): void {
  if (displayedKind !== 'flow-sequence') return;
  const flowId = diagramHost.dataset.flowId;
  const diagram = flowId === undefined ? undefined : flowDiagram(flowId);
  if (diagram === undefined) return;
  for (const reference of flowReferences(diagram.body ?? [])) {
    const group = Array.from(diagramHost.querySelectorAll<SVGGElement>('g[id]'))
      .find((candidate) => candidate.id === `flow-reference-${reference.id}`);
    if (group === undefined || flowDiagram(reference.targetFlowId) === undefined) continue;
    group.classList.add('archinsight-bundled-reference');
    group.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void showSequence(reference.targetFlowId, true);
    });
  }
}

function navigateSequenceBack(): void {
  const previous = sequenceStack.pop();
  if (previous === undefined) return;
  if (previous === '__graph__') {
    const graphSvg = diagramController?.snapshot().frame.svg ?? payload.diagram.svg;
    renderSvg(graphSvg, 'graph');
    titleNode.textContent = payload.title;
  } else {
    void showSequence(previous, false);
  }
  sequenceBack.hidden = sequenceStack.length === 0;
}

function fitDiagram(): void {
  const svg = diagramHost.querySelector<SVGSVGElement>('svg');
  if (svg === null) return;
  const dimensions = svgDimensions(svg);
  const availableWidth = Math.max(1, viewport.clientWidth - 32);
  const availableHeight = Math.max(1, viewport.clientHeight - 32);
  scale = clamp(Math.min(availableWidth / dimensions.width, availableHeight / dimensions.height), .05, 8);
  translateX = (viewport.clientWidth - dimensions.width * scale) / 2;
  translateY = (viewport.clientHeight - dimensions.height * scale) / 2;
  fitMode = true;
  applyTransform();
}

function resetDiagram(): void {
  const svg = diagramHost.querySelector<SVGSVGElement>('svg');
  if (svg === null) return;
  const dimensions = svgDimensions(svg);
  scale = 1;
  translateX = Math.max(16, (viewport.clientWidth - dimensions.width) / 2);
  translateY = Math.max(16, (viewport.clientHeight - dimensions.height) / 2);
  fitMode = false;
  applyTransform();
}

function zoomAt(factor: number, x: number, y: number): void {
  const next = clamp(scale * factor, .05, 8);
  const ratio = next / scale;
  translateX = x - (x - translateX) * ratio;
  translateY = y - (y - translateY) * ratio;
  scale = next;
  fitMode = false;
  applyTransform();
}

function applyTransform(): void {
  canvas.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
}

function svgDimensions(svg: SVGSVGElement): { width: number; height: number } {
  const viewBox = svg.viewBox.baseVal;
  const width = viewBox.width > 0 ? viewBox.width : svg.width.baseVal.value || svg.getBoundingClientRect().width || 1;
  const height = viewBox.height > 0 ? viewBox.height : svg.height.baseVal.value || svg.getBoundingClientRect().height || 1;
  return { width, height };
}

function interactiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, input, a, g.edge, g.node, g.cluster, g.flow-sequence-participant') !== null;
}

function flowReferences(body: readonly unknown[]): readonly { id: string; targetFlowId: string }[] {
  const references: { id: string; targetFlowId: string }[] = [];
  const visit = (items: readonly unknown[]): void => {
    for (const item of items) {
      if (typeof item !== 'object' || item === null) continue;
      const value = item as { kind?: string; id?: string; targetFlowId?: string; body?: readonly unknown[]; branches?: readonly { body?: readonly unknown[] }[] };
      if (value.kind === 'reference' && value.id !== undefined && value.targetFlowId !== undefined) {
        references.push({ id: value.id, targetFlowId: value.targetFlowId });
      }
      if (Array.isArray(value.body)) visit(value.body);
      for (const branch of value.branches ?? []) if (Array.isArray(branch.body)) visit(branch.body);
    }
  };
  visit(body);
  return references;
}

function requiredElement<T extends HTMLElement>(id: string): T {
  const value = document.getElementById(id);
  if (value === null) throw new Error(`Archinsight HTML viewer element '${id}' is missing`);
  return value as T;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
