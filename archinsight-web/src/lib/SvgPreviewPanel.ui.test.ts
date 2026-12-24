// @vitest-environment happy-dom

import SvgPreviewPanel from '@archinsight/workbench/svg-preview';
import type { DeploymentMode } from '@archinsight/workbench/diagram-quick-actions';
import { renderIdentity, type DiagramQuickActionMetadata, type FlowSequenceDiagram } from '@insight/language';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReactiveTestProps } from './SvgPreviewPanel.test-state.svelte';

const metadata: DiagramQuickActionMetadata = {
  'shop/storefront': {
    elementId: 'shop/storefront', canonicalElementId: 'shop/storefront', title: 'Storefront', hasChildren: true,
    hasDeployment: false, declaration: { sourceName: 'model.ai', line: 1, column: 1 }, isolateEligible: true, pathEligible: true
  },
  'shop/api': {
    elementId: 'shop/api', canonicalElementId: 'shop/api', title: 'API', hasChildren: true,
    hasDeployment: false, declaration: { sourceName: 'model.ai', line: 4, column: 5 }, isolateEligible: true, pathEligible: true
  },
  'shop/db': {
    elementId: 'shop/db', canonicalElementId: 'shop/db', title: 'Database', hasChildren: false,
    hasDeployment: true, declaration: { sourceName: 'model.ai', line: 8, column: 5 }, isolateEligible: true, pathEligible: true
  }
};

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180" viewBox="0 0 300 180">
  <g id="cluster_${renderIdentity('cluster', ['shop/storefront'])}" class="cluster">
    <polygon points="5,5 295,5 295,175 5,175" fill="none" stroke="#777"/>
    <text x="20" y="18">Storefront</text>
  </g>
  <g id="${renderIdentity('node', ['shop/api'])}" class="node">
    <polygon points="20,20 130,20 130,80 20,80" fill="#333" stroke="#777"/>
    <text x="75" y="50">API</text>
  </g>
  <g id="${renderIdentity('node', ['shop/db'])}" class="node">
    <a href="insight://goto?source=model.ai&amp;line=8&amp;column=5">
      <polygon points="170,90 280,90 280,150 170,150" fill="#333" stroke="#777"/>
      <text x="225" y="120">Database</text>
    </a>
  </g>
  <g id="${renderIdentity('edge', ['shop/api', 'shop/db', 'edge-1'])}" class="edge">
    <a href="insight://goto?source=model.ai&amp;line=12&amp;column=9">
      <path d="M130,50 L170,110" fill="none" stroke="#66ccff"/>
    </a>
  </g>
</svg>`;

const compactSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80">
  <g id="${renderIdentity('node', ['shop/api'])}" class="node">
    <polygon points="10,10 110,10 110,70 10,70" fill="#333" stroke="#777"/>
    <text x="60" y="40">API</text>
  </g>
</svg>`;

const flowSequenceSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180" viewBox="0 0 300 180">
  <g id="flow-participant-api-top" class="flow-sequence-participant flow-sequence-participant-top" data-flow-participant-id="api">
    <rect x="20" y="20" width="110" height="60" fill="#333"/><text x="75" y="50">API</text>
  </g>
  <g id="flow-participant-api-bottom" class="flow-sequence-participant flow-sequence-participant-bottom" data-flow-participant-id="api">
    <rect x="20" y="100" width="110" height="60" fill="#333"/><text x="75" y="130">API</text>
  </g>
  <g id="flow-participant-ghost-top" class="flow-sequence-participant flow-sequence-participant-top" data-flow-participant-id="ghost">
    <rect x="170" y="20" width="110" height="60" fill="#777"/><text x="225" y="50">Ghost</text>
  </g>
  <a href="insight://goto?source=login.ai&amp;line=3&amp;column=1" aria-label="Go to declaration">
    <title>Go to declaration</title>
    <g id="flow-reference-login" class="flow-sequence-reference">
      <rect x="20" y="82" width="260" height="16" fill="none"/><text x="150" y="94">ref: Login</text>
    </g>
  </a>
</svg>`;

const sequenceFlow: FlowSequenceDiagram = {
  id: 'checkout',
  title: 'Checkout',
  sourceIdentity: 'checkout-flow.ai',
  participants: [{
    id: 'api', localId: 'api', label: 'API', kind: 'imported', type: 'Service', elementId: 'shop/api',
    declaration: { sourceName: 'model.ai', line: 4, column: 5 }, attributes: {}
  }, {
    id: 'ghost', localId: 'ghost', label: 'Ghost', kind: 'unresolved', type: 'Element', attributes: {}
  }],
  steps: [],
  body: [{
    kind: 'reference', id: 'login', targetFlowId: 'login', title: 'Login', resolved: true,
    declaration: { sourceName: 'login.ai', line: 3, column: 1 }
  }]
};

const contextBoundarySvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180" viewBox="0 0 300 180">
  <g id="${renderIdentity('cluster', ['shop'])}" class="cluster">
    <a href="insight://goto?source=model.ai&amp;line=1&amp;column=1">
      <polygon points="5,5 295,5 295,175 5,175" fill="none" stroke="#777"/>
      <text x="20" y="18">Shop context</text>
    </a>
  </g>
</svg>`;

const deploymentSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180" viewBox="0 0 300 180">
  <g id="${renderIdentity('node', ['shop/api@@eu/k8s'])}" class="node">
    <a href="insight://goto?source=model.ai&amp;line=4&amp;column=5">
      <polygon points="20,20 130,20 130,80 20,80" fill="#333" stroke="#777"/>
      <text x="75" y="50">API</text>
    </a>
  </g>
  <g id="${renderIdentity('node', ['shop/db@@eu/k8s'])}" class="node">
    <polygon points="170,90 280,90 280,150 170,150" fill="#333" stroke="#777"/>
    <text x="225" y="120">Database</text>
  </g>
</svg>`;

let originalBounds: typeof Element.prototype.getBoundingClientRect;
let originalBBox: typeof SVGGElement.prototype.getBBox;

beforeEach(() => {
  originalBounds = Element.prototype.getBoundingClientRect;
  originalBBox = SVGGElement.prototype.getBBox;
  Element.prototype.getBoundingClientRect = function () {
    if (this instanceof SVGGElement) {
      const api = this.id.includes(new TextEncoder().encode('shop/api')[0]!.toString(16));
      return rect(api ? 20 : 170, api ? 20 : 90, 110, 60);
    }
    return rect(0, 0, 320, 200);
  };
  SVGGElement.prototype.getBBox = function () {
    const api = this.id.includes(new TextEncoder().encode('shop/api')[0]!.toString(16));
    return rect(api ? 20 : 170, api ? 20 : 90, 110, 60);
  };
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = originalBounds;
  SVGGElement.prototype.getBBox = originalBBox;
  document.body.innerHTML = '';
});

describe('SvgPreviewPanel quick actions', () => {
  it('renders a terminal diagram explanation instead of a retained SVG', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(SvgPreviewPanel, {
      target,
      props: {
        svg,
        notice: {
          kind: 'empty',
          title: 'C4 diagram is empty',
          detail: 'The current source contains no code-level elements.'
        }
      }
    });
    await settle();

    expect(target.querySelector('[role="status"]')?.textContent).toContain('C4 diagram is empty');
    expect(target.textContent).toContain('The current source contains no code-level elements.');
    expect(target.querySelector('[role="status"] svg')).toBeNull();
    expect(target.querySelector('.svg-host')).toBeNull();
    expect(target.querySelector('button')).toBeNull();

    await unmount(component);
  });

  it('marks a diagram explanation to use the themed panel background', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(SvgPreviewPanel, {
      target,
      props: {
        svg: undefined,
        notice: {
          kind: 'empty',
          title: 'C4 diagram is empty',
          detail: 'The current source contains no code-level elements.'
        }
      }
    });
    await settle();

    const preview = target.querySelector<HTMLElement>('.preview-pane')!;
    expect(preview.classList.contains('notice')).toBe(true);

    await unmount(component);
  });

  it('keeps quick-action controls opaque when the host theme uses transparent controls', async () => {
    const target = document.createElement('div');
    target.style.setProperty('--archinsight-control-bg', 'transparent');
    target.style.setProperty('--archinsight-panel-bg', 'transparent');
    document.body.append(target);
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg, quickActionMetadata: metadata }
    });
    await settle();

    const trigger = target.querySelector<HTMLButtonElement>('button[aria-label="Quick actions for API"]')!;
    expect(getComputedStyle(trigger).backgroundColor).not.toBe('transparent');
    trigger.click();
    await tick();
    const item = target.querySelector<HTMLButtonElement>('button[aria-label="Isolate"]')!;
    expect(getComputedStyle(item).backgroundColor).not.toBe('transparent');
    const label = item.querySelector<HTMLElement>('.radial-label')!;
    expect(getComputedStyle(label).backgroundColor).not.toBe('transparent');

    await unmount(component);
  });

  it('selects a node on a plain click and opens declaration only from the menu', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onOpenDeclaration = vi.fn();
    const onDiagramQuickAction = vi.fn();
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg, quickActionMetadata: metadata, onOpenDeclaration, onDiagramQuickAction }
    });
    await settle();

    const apiGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/api']))}`)!;
    apiGroup.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    expect(onOpenDeclaration).not.toHaveBeenCalled();
    expect(apiGroup.classList.contains('archinsight-node-selected')).toBe(true);

    const trigger = target.querySelector<HTMLButtonElement>('button[aria-label="Quick actions for API"]');
    expect(trigger).not.toBeNull();
    expect(trigger?.hasAttribute('title')).toBe(false);
    expect(target.querySelector('button[aria-label="Quick actions for Storefront"]')).toBeNull();
    expect(apiGroup.contains(trigger)).toBe(true);
    const triggerHost = trigger?.closest('foreignObject');
    expect(triggerHost?.getAttribute('x')).toBe('114');
    expect(triggerHost?.getAttribute('y')).toBe('20');
    trigger?.click();
    await tick();
    expect(target.querySelector<HTMLButtonElement>('button[aria-label="Isolate"]')).not.toBeNull();
    expect(target.querySelector<HTMLButtonElement>('button[aria-label="Drill down"]')).not.toBeNull();
    const deployment = target.querySelector<HTMLButtonElement>('button[aria-label^="Show deployment"]');
    expect(deployment?.getAttribute('aria-disabled')).toBe('true');
    expect(deployment?.hasAttribute('title')).toBe(false);
    const diff = target.querySelector<HTMLButtonElement>('button[aria-label="Diff"]');
    expect(diff?.getAttribute('aria-disabled')).toBe('true');
    expect(diff?.textContent?.trim()).toBe('± Diff');
    expect(target.textContent).not.toContain('Version history is unavailable');
    deployment?.focus();
    expect(document.activeElement).toBe(deployment);
    deployment?.click();
    expect(onDiagramQuickAction).not.toHaveBeenCalled();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await tick();
    expect(target.querySelector('[role="menu"]')).toBeNull();
    trigger?.click();
    await tick();
    target.querySelector<HTMLButtonElement>('button[aria-label="Go to declaration"]')?.click();
    expect(onDiagramQuickAction).toHaveBeenCalledWith('go-to-declaration', 'shop/api');

    await unmount(component);
  });

  it('uses the quick-action corner as a direct goto-source action on flow cards', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onOpenDeclaration = vi.fn();
    const onDiagramQuickAction = vi.fn();
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg: flowSequenceSvg, sequenceFlow, onOpenDeclaration, onDiagramQuickAction }
    });
    await settle();

    const sourceButtons = target.querySelectorAll<HTMLButtonElement>('button[aria-label="Go to API source"]');
    expect(sourceButtons).toHaveLength(2);
    expect(sourceButtons[0]?.textContent).toBe('⌘Go to declaration');
    const tooltip = sourceButtons[0]?.querySelector<HTMLElement>('.archinsight-flow-source-label');
    expect(tooltip?.textContent).toBe('Go to declaration');
    expect(getComputedStyle(tooltip!).backgroundColor).not.toBe('transparent');
    expect(target.querySelector('button[aria-label*="Ghost"]')).toBeNull();
    sourceButtons[0]?.click();
    await tick();
    expect(onOpenDeclaration).toHaveBeenCalledWith({ source: 'model.ai', line: 4, column: 5 });
    expect(onDiagramQuickAction).not.toHaveBeenCalled();
    expect(target.querySelector('[role="menu"]')).toBeNull();

    await unmount(component);
  });

  it('opens the target Flow declaration when its reference badge is clicked', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onOpenDeclaration = vi.fn();
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg: flowSequenceSvg, sequenceFlow, onOpenDeclaration }
    });
    await settle();

    const reference = target.querySelector<SVGGElement>('#flow-reference-login rect')!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    reference.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(onOpenDeclaration).toHaveBeenCalledWith({ source: 'login.ai', line: 3, column: 1 });

    await unmount(component);
  });

  it('does not expose flow goto-source actions when declaration navigation is unavailable', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg: flowSequenceSvg, sequenceFlow, declarationNavigationAvailable: false }
    });
    await settle();

    expect(target.querySelector('[data-flow-source-participant-id]')).toBeNull();

    await unmount(component);
  });

  it('does not navigate when a relationship arrow contains a declaration link', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onOpenDeclaration = vi.fn();
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg, quickActionMetadata: metadata, onOpenDeclaration }
    });
    await settle();

    const edge = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('edge', ['shop/api', 'shop/db', 'edge-1']))}`)!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    edge.querySelector('path')!.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(onOpenDeclaration).not.toHaveBeenCalled();

    await unmount(component);
  });

  it('blocks both SVG links and the declaration action when navigation is unavailable', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onOpenDeclaration = vi.fn();
    const onDiagramQuickAction = vi.fn();
    const component = mount(SvgPreviewPanel, {
      target,
      props: {
        svg,
        quickActionMetadata: metadata,
        declarationNavigationAvailable: false,
        onOpenDeclaration,
        onDiagramQuickAction
      }
    });
    await settle();

    const declarationTarget = target.querySelector<SVGGElement>(
      `#${CSS.escape(renderIdentity('node', ['shop/db']))}`
    )!.querySelector('polygon')!;
    const declarationClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    declarationTarget.dispatchEvent(declarationClick);
    expect(declarationClick.defaultPrevented).toBe(true);
    expect(onOpenDeclaration).not.toHaveBeenCalled();

    target.querySelector<HTMLButtonElement>('button[aria-label="Quick actions for API"]')?.click();
    await tick();
    const goto = target.querySelector<HTMLButtonElement>('button[aria-label^="Go to declaration"]');
    expect(goto?.getAttribute('aria-disabled')).toBe('true');
    goto?.click();
    expect(onDiagramQuickAction).not.toHaveBeenCalled();

    await unmount(component);
  });

  it('selects a boundary for presentation without exposing quick actions', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onOpenDeclaration = vi.fn();
    const onDiagramQuickAction = vi.fn();
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg, quickActionMetadata: metadata, onOpenDeclaration, onDiagramQuickAction }
    });
    await settle();

    const boundary = target.querySelector<SVGGElement>(
      `#${CSS.escape(`cluster_${renderIdentity('cluster', ['shop/storefront'])}`)}`
    )!;
    const polygon = boundary.querySelector('polygon')!;
    polygon.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
    polygon.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));

    expect(boundary.classList.contains('archinsight-node-selected')).toBe(true);
    expect(target.querySelector('button[aria-label="Quick actions for Storefront"]')).toBeNull();
    expect(onOpenDeclaration).not.toHaveBeenCalled();
    expect(onDiagramQuickAction).not.toHaveBeenCalled();

    polygon.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    expect(boundary.classList.contains('archinsight-node-selected')).toBe(false);

    await unmount(component);
  });

  it('selects a context boundary even though contexts have no element quick-action metadata', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onOpenDeclaration = vi.fn();
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg: contextBoundarySvg, quickActionMetadata: metadata, onOpenDeclaration }
    });
    await settle();

    const context = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('cluster', ['shop']))}`)!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    context.querySelector('polygon')!.dispatchEvent(click);
    await tick();

    expect(click.defaultPrevented).toBe(true);
    expect(context.classList.contains('archinsight-node-selected')).toBe(true);
    expect(onOpenDeclaration).not.toHaveBeenCalled();
    expect(target.querySelector('[role="menu"]')).toBeNull();

    await unmount(component);
  });

  it('selects a compatible target and gives an open menu priority on Escape', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onSelectPathTarget = vi.fn();
    const onOpenDeclaration = vi.fn();
    const component = mount(SvgPreviewPanel, {
      target,
      props: {
        svg,
        quickActionMetadata: metadata,
        findPathMode: {
          status: 'selecting-target', sourceId: 'shop/api', sourceTitle: 'API', scope: { view: 'c2' }
        },
        onSelectPathTarget,
        onOpenDeclaration
      }
    });
    await settle();

    const apiGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/api']))}`)!;
    const dbGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/db']))}`)!;
    const storefrontBoundary = target.querySelector<SVGGElement>(`#${CSS.escape(`cluster_${renderIdentity('cluster', ['shop/storefront'])}`)}`)!;
    expect(apiGroup.classList.contains('archinsight-path-source')).toBe(true);

    const trigger = target.querySelector<HTMLButtonElement>('button[aria-label="Quick actions for Database"]')!;
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    trigger.click();
    await tick();
    expect(target.querySelector('[role="menu"]')).not.toBeNull();
    expect(onSelectPathTarget).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    expect(target.querySelector('[role="menu"]')).toBeNull();

    const boundary = storefrontBoundary.querySelector('polygon')!;
    const boundaryPointer = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
    const boundaryClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    boundary.dispatchEvent(boundaryPointer);
    boundary.dispatchEvent(boundaryClick);
    expect(boundaryPointer.defaultPrevented).toBe(true);
    expect(boundaryClick.defaultPrevented).toBe(true);
    expect(onSelectPathTarget).not.toHaveBeenCalled();
    expect(onOpenDeclaration).not.toHaveBeenCalled();
    expect(storefrontBoundary.classList.contains('archinsight-node-selected')).toBe(false);

    dbGroup.querySelector('polygon')?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    expect(onSelectPathTarget).toHaveBeenCalledWith('shop/db');
    expect(onOpenDeclaration).not.toHaveBeenCalled();

    await unmount(component);
  });

  it('keeps the radial menu inside the visible viewport at an edge node', async () => {
    Element.prototype.getBoundingClientRect = function () {
      if (this instanceof HTMLButtonElement
          && this.getAttribute('aria-label') === 'Quick actions for Database') {
        return rect(304, 8, 16, 16);
      }
      return rect(0, 0, 320, 200);
    };
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg, quickActionMetadata: metadata }
    });
    await settle();

    const previewPane = target.querySelector<HTMLElement>('.preview-pane')!;
    const svgHost = target.querySelector<HTMLElement>('.svg-host')!;
    Object.defineProperties(previewPane, {
      clientWidth: { configurable: true, value: 320 },
      clientHeight: { configurable: true, value: 200 }
    });
    Object.defineProperties(svgHost, {
      scrollWidth: { configurable: true, value: 320 },
      scrollHeight: { configurable: true, value: 200 }
    });
    previewPane.dispatchEvent(new Event('scroll'));
    target.querySelector<HTMLButtonElement>('button[aria-label="Quick actions for Database"]')?.click();
    await tick();

    const menu = target.querySelector<HTMLElement>('[data-diagram-quick-actions-menu]');
    expect(menu?.style.left).toBe('312px');
    expect(menu?.style.top).toBe('16px');
    const itemCenters = [...target.querySelectorAll<HTMLElement>('.radial-item')].map((item) => ({
      x: 312 + Number.parseFloat(item.style.marginLeft),
      y: 16 + Number.parseFloat(item.style.marginTop)
    }));
    expect(itemCenters.every((center) => center.x >= 17 && center.x <= 303)).toBe(true);
    expect(itemCenters.every((center) => center.y >= 17 && center.y <= 183)).toBe(true);

    await unmount(component);
  });

  it('reports the show deployment action button as the picker anchor', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onDiagramQuickAction = vi.fn();
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg, quickActionMetadata: metadata, onDiagramQuickAction }
    });
    await settle();

    target.querySelector<HTMLButtonElement>('button[aria-label="Quick actions for Database"]')?.click();
    await tick();
    target.querySelector<HTMLButtonElement>('button[aria-label="Show deployment"]')?.click();

    expect(onDiagramQuickAction).toHaveBeenCalledWith('show-deployment', 'shop/db', {
      left: 0,
      top: 0,
      right: 320,
      bottom: 200
    });
    await unmount(component);
  });

  it('renders a quick-action deployment picker inside the diagram overlay', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(SvgPreviewPanel, {
      target,
      props: {
        svg,
        quickActionMetadata: metadata,
        deploymentEnvironments: [{ id: 'eu' }, { id: 'us' }],
        deploymentPickerOpen: true,
        deploymentPickerAnchor: { left: 100, top: 120, right: 134, bottom: 154 }
      }
    });
    await settle();

    const picker = target.querySelector<HTMLElement>('[aria-label="Select deployment environment"]');
    const pickerPosition = picker?.parentElement;
    expect(picker?.classList.contains('archinsight-picker')).toBe(true);
    expect(picker?.querySelector('.archinsight-picker__button')).not.toBeNull();
    expect(pickerPosition?.classList.contains('deployment-picker-position')).toBe(true);
    expect(pickerPosition?.closest('.quick-actions-overlay')).not.toBeNull();
    expect(pickerPosition?.style.left).toBe('8px');
    expect(pickerPosition?.style.top).toBe('120px');
    expect(picker?.style.position).toBe('');

    await unmount(component);
  });

  it('does not mix ordinary selection with Find path result highlights', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(SvgPreviewPanel, {
      target,
      props: {
        svg,
        quickActionMetadata: metadata,
        findPathMode: {
          status: 'showing-path',
          sourceId: 'shop/api',
          sourceTitle: 'API',
          targetId: 'shop/db',
          targetTitle: 'Database',
          scope: { view: 'c2' }
        }
      }
    });
    await settle();

    const apiGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/api']))}`)!;
    const dbGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/db']))}`)!;
    dbGroup.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));

    expect(apiGroup.classList.contains('archinsight-path-source')).toBe(true);
    expect(dbGroup.classList.contains('archinsight-path-target')).toBe(true);
    expect(apiGroup.classList.contains('archinsight-node-selected')).toBe(false);
    expect(dbGroup.classList.contains('archinsight-node-selected')).toBe(false);

    await unmount(component);
  });

  it('highlights the isolated focus with the ordinary selection frame', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(SvgPreviewPanel, {
      target,
      props: {
        svg,
        quickActionMetadata: metadata,
        isolateMode: { status: 'showing-isolate', elementId: 'shop/api', elementTitle: 'API' }
      }
    });
    await settle();

    const apiGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/api']))}`)!;
    const dbGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/db']))}`)!;

    expect(apiGroup.classList.contains('archinsight-node-selected')).toBe(true);
    expect(dbGroup.classList.contains('archinsight-node-selected')).toBe(false);

    await unmount(component);
  });

  it('highlights a linked deployment occurrence with the ordinary selection frame', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const props = new ReactiveTestProps<{
      svg: string | undefined;
      quickActionMetadata: DiagramQuickActionMetadata;
      deploymentMode: DeploymentMode;
    }>({
      svg,
      quickActionMetadata: metadata,
      deploymentMode: { status: 'idle' }
    }).value;
    const component = mount(SvgPreviewPanel, {
      target,
      props
    });
    await settle();

    props.svg = deploymentSvg;
    props.deploymentMode = {
      status: 'showing-deployment', elementId: 'shop/storefront', elementTitle: 'Storefront', environment: 'eu',
      focusElementIds: ['shop/api']
    };
    await settle();

    const apiGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/api@@eu/k8s']))}`)!;
    const dbGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/db@@eu/k8s']))}`)!;

    expect(apiGroup.classList.contains('archinsight-node-selected')).toBe(true);
    expect(dbGroup.classList.contains('archinsight-node-selected')).toBe(false);
    const source = readFileSync(
      resolve(process.cwd(), '../packages/archinsight-workbench/src/SvgPreviewPanel.svelte'),
      'utf8'
    );
    expect(source).toContain(':global(g.archinsight-node-selected polygon)');
    expect(source).not.toContain(':global(g.archinsight-node-selected > polygon)');
    expect(source).toContain('drop-shadow(0 0 1px var(--color-primary');
    expect(source).toContain('drop-shadow(0 0 7px color-mix(in srgb, var(--color-primary');
    expect(source).not.toContain('g.archinsight-node-selected path) {\n    stroke:');

    await unmount(component);
  });

  it('renders drillable cards as a stack from the existing quick-action metadata', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg, quickActionMetadata: metadata }
    });
    await settle();

    const apiGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/api']))}`)!;
    const dbGroup = target.querySelector<SVGGElement>(`#${CSS.escape(renderIdentity('node', ['shop/db']))}`)!;
    expect(apiGroup.classList.contains('archinsight-node-drillable')).toBe(true);
    expect(apiGroup.querySelector('polygon')?.classList.contains('archinsight-drillable-card')).toBe(true);
    expect(apiGroup.querySelectorAll('polygon')).toHaveLength(1);
    expect(dbGroup.classList.contains('archinsight-node-drillable')).toBe(false);
    expect(dbGroup.querySelector('.archinsight-drillable-card')).toBeNull();

    await unmount(component);
  });

  it('uses a plane transition for logical level buttons and namespaces the outgoing layer', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const props = new ReactiveTestProps<{
      svg: string;
      diagramMode: 'c1' | 'c2';
      diagramIdentity: string;
      quickActionMetadata: DiagramQuickActionMetadata;
    }>({ svg, diagramMode: 'c1', diagramIdentity: 'tab-1', quickActionMetadata: metadata }).value;
    const component = mount(SvgPreviewPanel, { target, props });
    await settle();

    props.diagramMode = 'c2';
    props.svg = compactSvg;
    await settle();

    const preview = target.querySelector<HTMLElement>('.preview-pane')!;
    const outgoing = target.querySelector<HTMLElement>('.diagram-transition-outgoing')!;
    expect(preview.dataset.diagramTransition).toBe('level-forward');
    expect(outgoing.getAttribute('aria-hidden')).toBe('true');
    expect(outgoing.querySelector('[id^="archinsight-leaving-"]')).not.toBeNull();
    expect(target.querySelectorAll(`#${CSS.escape(renderIdentity('node', ['shop/api']))}`)).toHaveLength(1);
    const source = readFileSync(
      resolve(process.cwd(), '../packages/archinsight-workbench/src/SvgPreviewPanel.svelte'),
      'utf8'
    );
    expect(source).toContain('--diagram-transition-easing: cubic-bezier(.25, .1, .25, 1)');
    expect(source).toContain('to { opacity: 0; transform: scale(2.35); }');
    expect(source).not.toContain('scale(3.2)');
    expect(source).toContain("const sharedFocalPoint = pendingTransition.kind === 'drill'");
    expect(source).toContain("const shiftX = pendingTransition.kind === 'drill' ? 0");
    expect(source).toContain('from { opacity: 0; transform: scale(.72); }');

    await unmount(component);
  });

  it('zooms through a Drill down anchor and reverses the channel on Back', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const props = new ReactiveTestProps<{
      svg: string;
      diagramMode: 'c2';
      diagramIdentity: string;
      quickActionMetadata: DiagramQuickActionMetadata;
      isolateMode: { status: 'idle' } | { status: 'showing-drill-down'; elementId: string; elementTitle: string };
    }>({
      svg,
      diagramMode: 'c2',
      diagramIdentity: 'tab-1',
      quickActionMetadata: metadata,
      isolateMode: { status: 'idle' }
    }).value;
    const component = mount(SvgPreviewPanel, { target, props });
    await settle();

    props.isolateMode = { status: 'showing-drill-down', elementId: 'shop/api', elementTitle: 'API' };
    props.svg = compactSvg;
    await settle();
    expect(target.querySelector<HTMLElement>('.preview-pane')?.dataset.diagramTransition).toBe('drill-forward');

    props.isolateMode = { status: 'idle' };
    props.svg = svg;
    await settle();
    expect(target.querySelector<HTMLElement>('.preview-pane')?.dataset.diagramTransition).toBe('drill-backward');
    expect(target.querySelectorAll('.diagram-transition-outgoing')).toHaveLength(1);

    await unmount(component);
  });

  it('restores the parent camera together with the diagram on Back', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onScaleChange = vi.fn();
    const props = new ReactiveTestProps<{
      svg: string;
      diagramMode: 'c2';
      diagramIdentity: string;
      quickActionMetadata: DiagramQuickActionMetadata;
      scale: number;
      onScaleChange: (scale: number) => void;
      isolateMode: { status: 'idle' } | { status: 'showing-drill-down'; elementId: string; elementTitle: string };
    }>({
      svg,
      diagramMode: 'c2',
      diagramIdentity: 'tab-1',
      quickActionMetadata: metadata,
      scale: 1,
      onScaleChange,
      isolateMode: { status: 'idle' }
    }).value;
    const component = mount(SvgPreviewPanel, { target, props });
    await settle();

    const previewPane = target.querySelector<HTMLElement>('.preview-pane')!;
    const svgHost = target.querySelector<HTMLElement>('.svg-host')!;
    Object.defineProperties(previewPane, {
      clientWidth: { configurable: true, value: 320 },
      clientHeight: { configurable: true, value: 200 }
    });
    Object.defineProperties(svgHost, {
      scrollWidth: { configurable: true, value: 960 },
      scrollHeight: { configurable: true, value: 720 }
    });
    previewPane.scrollLeft = 160;
    previewPane.scrollTop = 90;

    props.isolateMode = { status: 'showing-drill-down', elementId: 'shop/api', elementTitle: 'API' };
    props.svg = compactSvg;
    await settle();
    previewPane.scrollLeft = 24;
    previewPane.scrollTop = 18;
    props.scale = 2;
    await settle();

    props.isolateMode = { status: 'idle' };
    props.svg = svg;
    await settle();

    expect(previewPane.scrollLeft).toBe(160);
    expect(previewPane.scrollTop).toBe(90);
    expect(onScaleChange).toHaveBeenLastCalledWith(1);

    await unmount(component);
  });

  it('honors explicit quick-action requests when SVG arrives before the mode state', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const props = new ReactiveTestProps<{
      svg: string;
      diagramMode: 'c2';
      diagramIdentity: string;
      quickActionMetadata: DiagramQuickActionMetadata;
      transitionRequest?: {
        id: number;
        transition: { kind: 'drill'; direction: 'forward' | 'backward'; anchorIds: readonly string[] };
      };
    }>({
      svg,
      diagramMode: 'c2',
      diagramIdentity: 'tab-1',
      quickActionMetadata: metadata
    }).value;
    const component = mount(SvgPreviewPanel, { target, props });
    await settle();

    props.transitionRequest = {
      id: 1,
      transition: { kind: 'drill', direction: 'forward', anchorIds: ['shop/api'] }
    };
    props.svg = compactSvg;
    await settle();
    expect(target.querySelector<HTMLElement>('.preview-pane')?.dataset.diagramTransition).toBe('drill-forward');

    props.transitionRequest = {
      id: 2,
      transition: { kind: 'drill', direction: 'backward', anchorIds: ['shop/api'] }
    };
    props.svg = svg;
    await settle();
    expect(target.querySelector<HTMLElement>('.preview-pane')?.dataset.diagramTransition).toBe('drill-backward');

    await unmount(component);
  });

  it('swaps tabs without animating unrelated diagram identities', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const props = new ReactiveTestProps<{
      svg: string;
      diagramMode: 'c1' | 'c2';
      diagramIdentity: string;
    }>({ svg, diagramMode: 'c1', diagramIdentity: 'tab-1' }).value;
    const component = mount(SvgPreviewPanel, { target, props });
    await settle();

    props.diagramIdentity = 'tab-2';
    props.diagramMode = 'c2';
    props.svg = compactSvg;
    await settle();

    expect(target.querySelector<HTMLElement>('.preview-pane')?.dataset.diagramTransition).toBeUndefined();
    expect(target.querySelector('.diagram-transition-outgoing')).toBeNull();

    await unmount(component);
  });

  it('swaps immediately when the user requests reduced motion', async () => {
    const reducedMotion = vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    });
    const target = document.createElement('div');
    document.body.append(target);
    const props = new ReactiveTestProps<{ svg: string; diagramMode: 'c1' | 'c2' }>({
      svg,
      diagramMode: 'c1'
    }).value;
    const component = mount(SvgPreviewPanel, { target, props });
    await settle();

    props.diagramMode = 'c2';
    props.svg = compactSvg;
    await settle();

    expect(target.querySelector<HTMLElement>('.preview-pane')?.dataset.diagramTransition).toBeUndefined();
    expect(target.querySelector('.diagram-transition-outgoing')).toBeNull();

    await unmount(component);
    reducedMotion.mockRestore();
  });

  it('remeasures and clamps the viewport whenever the rendered SVG changes', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const props = new ReactiveTestProps<{
      svg: string | undefined;
      quickActionMetadata: DiagramQuickActionMetadata;
    }>({ svg, quickActionMetadata: metadata }).value;
    const component = mount(SvgPreviewPanel, {
      target,
      props
    });
    await settle();

    const previewPane = target.querySelector<HTMLElement>('.preview-pane')!;
    const svgHost = target.querySelector<HTMLElement>('.svg-host')!;
    Object.defineProperties(previewPane, {
      clientWidth: { configurable: true, value: 320 },
      clientHeight: { configurable: true, value: 200 },
      scrollWidth: { configurable: true, value: 900 },
      scrollHeight: { configurable: true, value: 700 }
    });
    Object.defineProperties(svgHost, {
      scrollWidth: { configurable: true, value: 320 },
      scrollHeight: { configurable: true, value: 200 }
    });
    previewPane.scrollLeft = 160;
    previewPane.scrollTop = 90;
    props.svg = compactSvg;
    await settle();

    expect(previewPane.style.getPropertyValue('--diagram-width')).toBe('120px');
    expect(previewPane.style.getPropertyValue('--diagram-height')).toBe('80px');
    expect(previewPane.scrollLeft).toBe(0);
    expect(previewPane.scrollTop).toBe(0);
    expect(target.querySelector<HTMLElement>('.quick-actions-overlay')?.style.width).toBe('320px');
    expect(target.querySelector<HTMLElement>('.quick-actions-overlay')?.style.height).toBe('200px');

    await unmount(component);
  });

  it('reconnects quick actions after the SVG host is removed and mounted again', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const props = new ReactiveTestProps<{
      svg: string | undefined;
      quickActionMetadata: DiagramQuickActionMetadata;
    }>({ svg, quickActionMetadata: metadata }).value;
    const component = mount(SvgPreviewPanel, { target, props });
    await settle();
    expect(target.querySelector('button[aria-label="Quick actions for API"]')).not.toBeNull();

    props.svg = undefined;
    await settle();
    expect(target.querySelector('.svg-host')).toBeNull();

    props.svg = svg;
    await settle();
    expect(target.querySelector('button[aria-label="Quick actions for API"]')).not.toBeNull();

    await unmount(component);
  });

  it('turns a mouse wheel event into cursor-anchored diagram zoom intent', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    let props: { svg: string; scale: number; onScaleChange: (scale: number) => void };
    const onScaleChange = vi.fn((nextScale: number) => { props.scale = nextScale; });
    props = new ReactiveTestProps({ svg, scale: 1, onScaleChange }).value;
    const component = mount(SvgPreviewPanel, {
      target,
      props
    });
    await settle();

    const previewPane = target.querySelector<HTMLElement>('.preview-pane')!;
    const svgElement = target.querySelector<SVGSVGElement>('svg')!;
    svgElement.getBoundingClientRect = () => rect(40, 20, 300 * props.scale, 180 * props.scale);
    previewPane.scrollLeft = 100;
    previewPane.scrollTop = 60;
    const event = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: 190,
      clientY: 110,
      deltaMode: WheelEvent.DOM_DELTA_LINE,
      deltaY: -3
    });
    previewPane.dispatchEvent(event);
    await settle();

    expect(event.defaultPrevented).toBe(true);
    expect(onScaleChange).toHaveBeenCalledOnce();
    expect(onScaleChange.mock.calls[0]![0]).toBeGreaterThan(1);
    expect(previewPane.scrollLeft).toBeGreaterThan(100);
    expect(previewPane.scrollTop).toBeGreaterThan(60);

    await unmount(component);
  });

  it('pans two-axis trackpad input without changing diagram scale', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onScaleChange = vi.fn();
    const component = mount(SvgPreviewPanel, {
      target,
      props: { svg, scale: 1, onScaleChange }
    });
    await settle();

    const previewPane = target.querySelector<HTMLElement>('.preview-pane')!;
    previewPane.scrollLeft = 20;
    previewPane.scrollTop = 30;
    const event = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: 160,
      clientY: 100,
      deltaX: 8,
      deltaY: 12
    });
    previewPane.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(previewPane.scrollLeft).toBe(28);
    expect(previewPane.scrollTop).toBe(42);
    expect(onScaleChange).not.toHaveBeenCalled();

    await unmount(component);
  });
});

async function settle(): Promise<void> {
  await tick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await tick();
}

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return {
    x, y, width, height, top: y, left: x, right: x + width, bottom: y + height,
    toJSON: () => ({ x, y, width, height })
  } as DOMRect;
}
