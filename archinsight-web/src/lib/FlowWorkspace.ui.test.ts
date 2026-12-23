// @vitest-environment happy-dom

import WorkspaceEditor from '@archinsight/workbench/workspace-editor';
import SvgPreviewPanel from '@archinsight/workbench/svg-preview';
import { flowClassToken, flowStepClassToken, renderIdentity, type FlowSequenceDiagram } from '@insight/language';
import { mount, tick, unmount } from 'svelte';
import { createClassComponent } from 'svelte/legacy';
import { afterEach, describe, expect, it, vi } from 'vitest';

const flow: FlowSequenceDiagram = {
  id: 'checkout',
  title: 'Checkout',
  description: 'Place an order',
  sourceIdentity: 'checkout.ai',
  declaration: { sourceName: 'checkout.ai', line: 3, column: 1, endLine: 24, endColumn: 1 },
  participants: [
    { id: 'customer', localId: 'customer', label: 'Customer', kind: 'local', type: 'Actor', attributes: {} },
    { id: 'api', localId: 'api', label: 'API', kind: 'imported', type: 'Component', elementId: 'shop/api', attributes: {} }
  ],
  steps: [{
    id: 'step-1', ordinal: 1, source: 'customer', target: 'api', label: 'checkout',
    codeSymbol: 'checkout', codeSource: 'src/CheckoutController.ts', description: 'Submits checkout', type: 'wire',
    operator: '->', authoredOperator: '->', traversalDirection: 'forward', asynchronous: false,
    conformance: 'local', matchedEdgeIds: [], attributes: {
      codeSymbol: ['checkout'], codeSource: ['src/CheckoutController.ts'], description: ['Submits checkout']
    }
  }]
};

afterEach(() => { document.body.innerHTML = ''; });

describe('flow workspace UI', () => {
  it('opens the searchable flow picker from a connection without adding a toolbar button', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onOpenDeclaration = vi.fn();
    const onCloseQuickActions = vi.fn();
    const flowWithHiddenStep: FlowSequenceDiagram = {
      ...flow,
      steps: [...flow.steps, { ...flow.steps[0]!, id: 'step-2', ordinal: 2 }]
    };
    const edgeSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 30"><g id="${renderIdentity('edge', ['wire'])}" class="edge ${flowClassToken(flow.id)} ${flowStepClassToken(flow.id, 1, 'forward')}"><path d="M0 15 L100 15" /></g></svg>`;
    const component = mount(WorkspaceEditor, { target, props: { ...workspaceProps([flowWithHiddenStep]), svg: edgeSvg, onOpenDeclaration, onCloseQuickActions } });
    await tick();

    expect(target.querySelector('button[aria-label="Flows"]')).toBeNull();
    target.querySelector('.archinsight-edge-hit-target')?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, clientX: 40, clientY: 18 }));
    await tick();
    expect(target.querySelector('[role="dialog"][aria-label="Flows using this connection"]')).not.toBeNull();

    target.querySelector<HTMLButtonElement>('[role="option"]')?.click();
    await tick();
    expect(target.querySelector('[aria-label="Flow playback mode"]')).not.toBeNull();
    expect(target.querySelector<HTMLButtonElement>('button[aria-label="Previous flow step"]')).not.toBeNull();
    expect(target.querySelector<HTMLButtonElement>('button[aria-label="Next flow step"]')).not.toBeNull();
    target.querySelector<HTMLButtonElement>('button[aria-label="Pause flow playback"]')?.click();
    await tick();
    expect(target.querySelector('button[aria-label="Play flow"]')).not.toBeNull();
    target.querySelector<HTMLButtonElement>('button[aria-label="Next flow step"]')?.click();
    await tick();
    expect(target.querySelector('[aria-label="Flow playback mode"]')?.textContent).toContain('Flow: Checkout');
    expect(target.querySelector('[aria-label="Flow playback mode"]')?.textContent).not.toContain('step 1');
    target.querySelector<HTMLButtonElement>('button[aria-label="Next flow step"]')?.click();
    await tick();
    expect(target.querySelector('[aria-label="Flow playback mode"]')?.textContent).not.toContain('step 2');
    target.querySelector<HTMLButtonElement>('button[aria-label="Back to diagram"]')?.click();
    await tick();
    expect(target.querySelector('[aria-label="Flow playback mode"]')).toBeNull();
    expect(onCloseQuickActions).not.toHaveBeenCalled();

    target.querySelector('.archinsight-edge-hit-target')?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, clientX: 40, clientY: 18 }));
    await tick();
    target.querySelector<HTMLButtonElement>('[role="option"]')?.click();
    await tick();
    target.querySelector<HTMLButtonElement>('button[aria-label="Exit to diagram"]')?.click();
    await tick();
    expect(target.querySelector('[aria-label="Flow playback mode"]')).toBeNull();
    expect(onCloseQuickActions).toHaveBeenCalledOnce();

    target.querySelector('.archinsight-edge-hit-target')?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, clientX: 40, clientY: 18 }));
    await tick();
    const source = target.querySelector<HTMLButtonElement>('button[aria-label="Go to Checkout flow source"]');
    expect(source?.textContent?.trim()).toBe('⌘');
    source?.click();
    expect(onOpenDeclaration).toHaveBeenCalledWith({ source: 'checkout.ai', line: 3, column: 1 });
    await tick();
    expect(target.querySelector('.svg-host svg')?.getAttribute('viewBox')).toBe('0 0 100 30');
    expect(target.querySelector('button[aria-label="Back to architecture"]')).toBeNull();

    await unmount(component);
  });

  it('opens the same picker as an edge quick action with only matching flows', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onSelectFlow = vi.fn();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 30"><g id="${renderIdentity('edge', ['wire'])}" class="edge ${flowClassToken(flow.id)} ${flowStepClassToken(flow.id, 1, 'forward')}"><path d="M0 15 L100 15" stroke-width="2" /><text x="50" y="10">checkout</text></g></svg>`;
    const component = mount(SvgPreviewPanel, { target, props: { svg, flowDiagrams: [flow], onSelectFlow } });
    await tick();

    const hitTarget = target.querySelector<SVGPathElement>('.archinsight-edge-hit-target');
    expect(hitTarget?.getAttribute('stroke-width')).toBe('8');
    expect(hitTarget?.getAttribute('vector-effect')).toBe('non-scaling-stroke');
    hitTarget?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, clientX: 40, clientY: 18 }));
    await tick();
    expect(target.querySelectorAll('.archinsight-edge-hit-target')).toHaveLength(1);
    expect(target.querySelector('[role="dialog"][aria-label="Flows using this connection"]')).not.toBeNull();
    target.querySelector<HTMLButtonElement>('.archinsight-picker__footer button:last-child')?.click();
    await tick();

    target.querySelector('text')?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, clientX: 50, clientY: 10 }));
    await tick();
    expect(target.querySelector('[role="dialog"][aria-label="Flows using this connection"]')).not.toBeNull();
    target.querySelector<HTMLButtonElement>('[role="option"]')?.click();
    expect(onSelectFlow).toHaveBeenCalledWith(flow.id);

    await unmount(component);
  });

  it('explains infrastructure exposure without claiming a proven failure', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onSelectFlow = vi.fn();
    const onOpenFlowSource = vi.fn();
    const infrastructureId = 'eu/redis';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 30"><g id="${renderIdentity('node', [infrastructureId])}" class="node archinsight-flow-impact"><rect width="100" height="30" /></g></svg>`;
    const component = mount(SvgPreviewPanel, { target, props: {
      svg, flowDiagrams: [flow], onSelectFlow, onOpenFlowSource,
      quickActionMetadata: {
        [infrastructureId]: {
          elementId: infrastructureId, canonicalElementId: infrastructureId, title: 'Redis', hasChildren: false,
          hasDeployment: false, isolateEligible: true, pathEligible: true
        }
      },
      infrastructureFlowImpacts: {
        [infrastructureId]: [{
          infrastructureId, flowId: flow.id, title: flow.title, sourceIdentity: flow.sourceIdentity,
          environment: 'eu', ordinals: [1], kinds: ['route'], evidencePaths: [['eu/api', infrastructureId]]
        }]
      }
    } });
    await tick();

    target.querySelector('rect')?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, clientX: 40, clientY: 15 }));
    await tick();
    const picker = target.querySelector('[role="dialog"][aria-label="Affected flows"]');
    expect(picker?.textContent).toContain('Structural exposure, not a proven failure outcome');
    expect(picker?.textContent).toContain('eu · route · steps 1');
    const source = target.querySelector<HTMLButtonElement>('button[aria-label="Go to Checkout flow source"]');
    expect(source?.textContent?.trim()).toBe('⌘');
    source?.click();
    expect(onOpenFlowSource).toHaveBeenCalledWith(flow.id);

    target.querySelector('rect')?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, clientX: 40, clientY: 15 }));
    await tick();
    target.querySelector<HTMLButtonElement>('[role="option"]')?.click();
    expect(onSelectFlow).toHaveBeenCalledWith(flow.id);

    await unmount(component);
  });

  it('renders a source-faithful sequence lazily and returns to the architecture diagram', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onDisplayedDiagramArtifactChange = vi.fn();
    const component = mount(WorkspaceEditor, {
      target,
      props: { ...workspaceProps([flow]), activeSourceIdentity: 'checkout.ai', onDisplayedDiagramArtifactChange }
    });

    await waitFor(() => target.querySelector('button[aria-label="Back to architecture"]') !== null);
    await waitFor(() => target.querySelector('.svg-host svg')?.textContent?.includes('Customer') === true);
    expect(target.querySelector('.svg-host svg')?.textContent).toContain('checkout');
    expect(target.querySelector('.flow-sequence-back')).toBeNull();
    expect(onDisplayedDiagramArtifactChange).toHaveBeenLastCalledWith(expect.objectContaining({
      fileName: 'checkout.ai',
      svg: expect.stringContaining('Customer')
    }));

    target.querySelector<HTMLButtonElement>('button[aria-label="Back to architecture"]')?.click();
    await waitFor(() => target.querySelector('.svg-host svg')?.getAttribute('viewBox') === '0 0 10 10');
    expect(target.querySelector('button[aria-label="Back to architecture"]')).toBeNull();
    expect(target.querySelector('.svg-host svg')?.getAttribute('viewBox')).toBe('0 0 10 10');
    expect(onDisplayedDiagramArtifactChange).toHaveBeenLastCalledWith(undefined);

    await unmount(component);
  });

  it('keeps a flow sequence scoped to its owning tab', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const architectureSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-architecture="original" viewBox="0 0 24 24"><rect width="24" height="24" /></svg>';
    const component = createClassComponent({
      component: WorkspaceEditor,
      target,
      props: {
        ...workspaceProps([flow]),
        svg: architectureSvg,
        diagramIdentity: 'flow-tab',
        activeSourceIdentity: 'checkout.ai',
        projectQueries: [{ name: 'impact', paths: ['impact.aiq'] }]
      }
    });

    await waitFor(() => target.querySelector('.flow-sequence-background') !== null);
    expect([...target.querySelectorAll<HTMLButtonElement>('[aria-label="View query preset"] button')]
      .every((button) => button.disabled)).toBe(true);
    expect(target.querySelector<HTMLButtonElement>('[aria-label="Custom view"]')?.disabled).toBe(true);
    expect(target.querySelector<HTMLButtonElement>('[aria-label="Edit query"]')?.disabled).toBe(true);
    expect(target.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')?.disabled).toBe(false);
    component.$set({
      diagramIdentity: 'architecture-tab',
      svg: architectureSvg
    });
    await waitFor(() => target.querySelector('.svg-host svg')?.getAttribute('viewBox') === '0 0 24 24');

    expect(target.querySelector('.flow-sequence-background')).toBeNull();
    expect(target.querySelector('button[aria-label="Back to architecture"]')).toBeNull();
    expect(target.querySelector('.svg-host svg')?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect([...target.querySelectorAll<HTMLButtonElement>('[aria-label="View query preset"] button')]
      .every((button) => !button.disabled)).toBe(true);
    expect(target.querySelector<HTMLButtonElement>('[aria-label="Custom view"]')?.disabled).toBe(false);
    expect(target.querySelector<HTMLButtonElement>('[aria-label="Edit query"]')?.disabled).toBe(false);

    component.$set({ diagramIdentity: 'flow-tab' });
    await waitFor(() => target.querySelector('.flow-sequence-background') !== null);
    expect(target.querySelector('button[aria-label="Back to architecture"]')).not.toBeNull();

    component.$destroy();
  });
});

function workspaceProps(flowDiagrams: readonly FlowSequenceDiagram[]) {
  return {
    active: true,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" data-architecture="true" viewBox="0 0 10 10"><circle cx="5" cy="5" r="3" /></svg>',
    flowDiagrams,
    diagramMode: 'c1' as const,
    query: '',
    editorHost: document.createElement('div'),
    messagesPanel: document.createElement('div'),
    onSelectDiagramMode: vi.fn(), onToggleQuery: vi.fn(), onQueryChange: vi.fn(),
    onQueryPanelHeightChange: vi.fn(), onZoomIn: vi.fn(), onZoomOut: vi.fn(),
    onFitDiagram: vi.fn(), onActualSize: vi.fn(), onSelectViewMode: vi.fn(),
    onRefresh: vi.fn(), onEditorSplitRatioChange: vi.fn(), onDiagramVisibleScaleChange: vi.fn(),
    onOpenDeclaration: vi.fn(), onBeginMessagesResize: vi.fn()
  };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await tick();
    if (predicate()) return;
  }
  expect(predicate()).toBe(true);
}
