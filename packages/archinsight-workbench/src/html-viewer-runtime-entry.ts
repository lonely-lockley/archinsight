import type { FlowSequenceDiagram } from '@insight/language';
import { parseFlowClassToken } from '@insight/language/flow-render-identity';
import { createFlowPlaybackController, resolveFlowPlaybackPath, type FlowPlaybackController } from './flow-playback';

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
    readonly sourceIdentity?: string;
    readonly scope?: Readonly<Record<string, string | number | boolean | null>>;
  };
  readonly flows: readonly BundledFlow[];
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
const flowPicker = requiredElement<HTMLElement>('archinsight-flow-picker');
const flowSearch = requiredElement<HTMLInputElement>('archinsight-flow-search');
const flowList = requiredElement<HTMLElement>('archinsight-flow-list');
const playback = requiredElement<HTMLElement>('archinsight-playback');
const playbackTitle = requiredElement<HTMLElement>('archinsight-playback-title');
const infoPanel = requiredElement<HTMLElement>('archinsight-info');
const infoTitle = requiredElement<HTMLElement>('archinsight-info-title');
const infoBody = requiredElement<HTMLElement>('archinsight-info-body');
const sequenceBack = requiredElement<HTMLButtonElement>('archinsight-sequence-back');
const scopeLabel = requiredElement<HTMLElement>('archinsight-scope');
const flowById = new Map(payload.flows.map((flow) => [flow.diagram.id, flow]));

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

renderInitialDiagram();
scopeLabel.textContent = diagramScopeLabel();
wireControls();
wireViewport();
new ResizeObserver(() => {
  if (fitMode) fitDiagram();
}).observe(viewport);

function renderInitialDiagram(): void {
  if (payload.diagram.kind === 'flow-sequence' && payload.diagram.activeFlowId !== undefined) {
    renderSvg(payload.diagram.svg, 'flow-sequence');
    diagramHost.dataset.flowId = payload.diagram.activeFlowId;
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
        case 'fullscreen': void toggleFullscreen(); break;
        case 'flow-previous': playbackController?.previous(); syncPlaybackState(); break;
        case 'flow-toggle': playbackController?.toggle(); syncPlaybackState(); break;
        case 'flow-next': playbackController?.next(); syncPlaybackState(); break;
        case 'flow-sequence': if (selectedFlowId !== undefined) showSequence(selectedFlowId, true); break;
        case 'flow-close': closePlayback(); break;
        case 'picker-close': closeFlowPicker(); break;
        case 'info-close': closeInfo(); break;
      }
    });
  }
  flowSearch.addEventListener('input', renderFlowPickerList);
  sequenceBack.addEventListener('click', navigateSequenceBack);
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

function renderSvg(svg: string, kind: 'graph' | 'flow-sequence'): void {
  closePlayback();
  closeFlowPicker();
  closeInfo();
  displayedKind = kind;
  diagramHost.innerHTML = svg;
  diagramHost.dataset.kind = kind;
  registerEdgeInteractionTargets();
  wireDiagramInteractions();
  sequenceBack.hidden = kind !== 'flow-sequence' || sequenceStack.length === 0;
  requestAnimationFrame(fitDiagram);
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
}

function wireDiagramInteractions(): void {
  diagramHost.addEventListener('click', handleDiagramClick);
  if (displayedKind !== 'flow-sequence') return;
  for (const flow of payload.flows) {
    for (const reference of flowReferences(flow.diagram.body ?? [])) {
      const group = Array.from(diagramHost.querySelectorAll<SVGGElement>('g[id]'))
        .find((candidate) => candidate.id === `flow-reference-${reference.id}`);
      if (group === undefined || !flowById.has(reference.targetFlowId)) continue;
      group.classList.add('archinsight-bundled-reference');
      group.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        showSequence(reference.targetFlowId, true);
      });
    }
  }
}

function handleDiagramClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : undefined;
  if (target === undefined) return;
  const selectable = target.closest<SVGGElement>('g.edge, g.node, g.cluster, g.flow-sequence-participant');
  if (displayedKind === 'graph' && selectable?.classList.contains('edge') === true) {
    event.preventDefault();
    selectDiagramItem(selectable, true);
    return;
  }
  const declaration = target.closest('a')?.getAttribute('href');
  if (declaration?.startsWith('insight://goto?') === true) {
    event.preventDefault();
    showDeclaration(declaration);
    return;
  }
  if (selectable === null) {
    clearSelection();
    return;
  }
  selectDiagramItem(selectable, false);
}

function selectDiagramItem(selectable: SVGGElement, includeFlows: boolean): void {
  clearSelection();
  selectable.classList.add('archinsight-offline-selected');
  const title = selectable.querySelector('title')?.textContent?.trim()
    || selectable.getAttribute('aria-label')
    || selectable.id
    || 'Diagram item';
  const flowIds = includeFlows ? edgeFlowIds(selectable) : [];
  showInfo(title, flowIds.length === 0
    ? 'Selected from the exported diagram.'
    : `${flowIds.length} bundled flow${flowIds.length === 1 ? '' : 's'} use this relationship.`);
  if (flowIds.length > 0) openFlowPicker(flowIds);
}

function edgeFlowIds(element: Element): readonly string[] {
  return [...new Set(Array.from(element.classList, parseFlowClassToken)
    .filter((flowId): flowId is string => flowId !== undefined && flowById.has(flowId)))];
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
    const flow = flowById.get(id);
    if (flow === undefined) continue;
    const name = flow.diagram.title || id;
    const description = flow.diagram.description ?? '';
    if (query.length > 0 && !`${id}\n${name}\n${description}`.toLocaleLowerCase().includes(query)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'flow-option';
    const heading = document.createElement('strong');
    heading.textContent = name;
    const identity = document.createElement('span');
    identity.textContent = id;
    button.append(heading, identity);
    if (description.length > 0) {
      const detail = document.createElement('small');
      detail.textContent = description;
      button.append(detail);
    }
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
  const flow = flowById.get(flowId);
  if (flow === undefined) return;
  playbackController?.close();
  selectedFlowId = flowId;
  playbackController = createFlowPlaybackController(resolveFlowPlaybackPath(diagramHost, flowId, flow.diagram.steps));
  playbackTitle.textContent = flow.diagram.title || flowId;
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

function showSequence(flowId: string, push: boolean): void {
  const flow = flowById.get(flowId);
  if (flow === undefined) return;
  if (push && displayedKind === 'flow-sequence') {
    const current = diagramHost.dataset.flowId;
    if (current !== undefined) sequenceStack.push(current);
  } else if (push && payload.diagram.kind === 'graph') {
    sequenceStack.push('__graph__');
  }
  renderSvg(flow.svg, 'flow-sequence');
  diagramHost.dataset.flowId = flowId;
  requiredElement<HTMLElement>('archinsight-title').textContent = flow.diagram.title || flowId;
  sequenceBack.hidden = sequenceStack.length === 0;
}

function navigateSequenceBack(): void {
  const previous = sequenceStack.pop();
  if (previous === undefined) return;
  if (previous === '__graph__') {
    renderSvg(payload.diagram.svg, 'graph');
    diagramHost.removeAttribute('data-flow-id');
    requiredElement<HTMLElement>('archinsight-title').textContent = payload.title;
  } else {
    const flow = flowById.get(previous);
    if (flow !== undefined) {
      renderSvg(flow.svg, 'flow-sequence');
      diagramHost.dataset.flowId = previous;
      requiredElement<HTMLElement>('archinsight-title').textContent = flow.diagram.title || previous;
    }
  }
  sequenceBack.hidden = sequenceStack.length === 0;
}

function showDeclaration(href: string): void {
  try {
    const url = new URL(href);
    const source = url.searchParams.get('source');
    const line = url.searchParams.get('line');
    const column = url.searchParams.get('column');
    showInfo('Declaration', [source, line === null ? undefined : `line ${line}`, column === null ? undefined : `column ${column}`]
      .filter((value): value is string => value !== undefined && value.length > 0).join(' · '));
  } catch {
    showInfo('Declaration', 'Bundled declaration metadata is invalid.');
  }
}

function showInfo(title: string, body: string): void {
  infoTitle.textContent = title;
  infoBody.textContent = body;
  infoPanel.hidden = false;
}

function closeInfo(): void {
  infoPanel.hidden = true;
}

function clearSelection(): void {
  for (const selected of diagramHost.querySelectorAll('.archinsight-offline-selected')) {
    selected.classList.remove('archinsight-offline-selected');
  }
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

async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement === null) await document.documentElement.requestFullscreen?.();
  else await document.exitFullscreen?.();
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

function diagramScopeLabel(): string {
  return [
    payload.diagram.sourceIdentity,
    ...Object.entries(payload.diagram.scope ?? {}).map(([name, value]) => `${name}: ${String(value)}`),
  ].filter((value): value is string => value !== undefined && value.length > 0).join(' · ');
}
