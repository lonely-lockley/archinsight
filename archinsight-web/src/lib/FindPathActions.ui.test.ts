// @vitest-environment happy-dom

import FindPathActions from '@archinsight/workbench/find-path-actions';
import type { FlowSequenceDiagram } from '@insight/language';
import { mount, tick, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('FindPathActions', () => {
  it('renders flow playback as the top diagram mode layer', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onPreviousFlowStep = vi.fn();
    const onToggleFlowPlayback = vi.fn();
    const onNextFlowStep = vi.fn();
    const onBackFlowPlayback = vi.fn();
    const onCloseFlowPlayback = vi.fn();
    const flow: FlowSequenceDiagram = {
      id: 'checkout', title: 'Checkout', sourceIdentity: 'checkout.ai', participants: [], steps: []
    };
    const component = mount(FindPathActions, {
      target,
      props: {
        flow,
        flowPlaybackState: { flowId: flow.id, status: 'paused', focusedPlaybackOrder: 3, revision: 1 },
        isolateMode: { status: 'showing-isolate', elementId: 'shop/api', elementTitle: 'API' },
        onPreviousFlowStep,
        onToggleFlowPlayback,
        onNextFlowStep,
        onBackFlowPlayback,
        onCloseFlowPlayback,
      }
    });
    await tick();

    expect(target.querySelector('[aria-label="Flow playback mode"]')).not.toBeNull();
    expect(target.textContent).toContain('Flow: Checkout');
    expect(target.textContent).not.toContain('step 3');
    expect(target.textContent).not.toContain('Isolated: API');
    target.querySelector<HTMLButtonElement>('button[aria-label="Previous flow step"]')?.click();
    target.querySelector<HTMLButtonElement>('button[aria-label="Play flow"]')?.click();
    target.querySelector<HTMLButtonElement>('button[aria-label="Next flow step"]')?.click();
    expect(onPreviousFlowStep).toHaveBeenCalledOnce();
    expect(onToggleFlowPlayback).toHaveBeenCalledOnce();
    expect(onNextFlowStep).toHaveBeenCalledOnce();

    target.querySelector<HTMLButtonElement>('button[aria-label="Back to diagram"]')?.click();
    expect(onBackFlowPlayback).toHaveBeenCalledOnce();
    target.querySelector<HTMLButtonElement>('button[aria-label="Exit to diagram"]')?.click();
    expect(onCloseFlowPlayback).toHaveBeenCalledOnce();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onBackFlowPlayback).toHaveBeenCalledTimes(2);

    await unmount(component);
  });

  it('shows a persistent source prompt in the toolbar and supports explicit cancellation', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onCancel = vi.fn();
    const component = mount(FindPathActions, {
      target,
      props: {
        mode: { status: 'selecting-target', sourceId: 'shop/api', sourceTitle: 'API', scope: { view: 'c2' } },
        onCancel
      }
    });
    await tick();

    expect(target.textContent).toContain('Find path: API → select target');
    target.querySelector<HTMLButtonElement>('button[aria-label="Cancel find path"]')?.click();
    expect(onCancel).toHaveBeenCalledOnce();

    await unmount(component);
  });

  it('returns from a shown path with the toolbar action or Escape except while a radial menu is open', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const menu = document.createElement('div');
    menu.dataset.diagramQuickActionsMenu = '';
    document.body.append(menu);
    const onBackQuickAction = vi.fn();
    const onCloseQuickActions = vi.fn();
    const onReverse = vi.fn();
    const component = mount(FindPathActions, {
      target,
      props: {
        mode: {
          status: 'showing-path', sourceId: 'shop/api', sourceTitle: 'API',
          targetId: 'shop/db', targetTitle: 'Database', scope: { view: 'c2' }
        },
        onBackQuickAction,
        onCloseQuickActions,
        onReverse
      }
    });
    await tick();

    expect(target.querySelector('[aria-label="Find path mode"]')).not.toBeNull();
    expect(target.textContent).toContain('Path: API → Database');
    expect(target.querySelector<HTMLButtonElement>('button[aria-label="Back to diagram"]')).not.toBeNull();
    const reverse = target.querySelector<HTMLButtonElement>('button[aria-label="Reverse path direction"]');
    expect(reverse).not.toBeNull();
    expect(reverse?.querySelector('.codicon-sync')).not.toBeNull();
    reverse?.click();
    expect(onReverse).toHaveBeenCalledOnce();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onBackQuickAction).not.toHaveBeenCalled();
    menu.remove();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onBackQuickAction).toHaveBeenCalledOnce();

    target.querySelector<HTMLButtonElement>('button[aria-label="Back to diagram"]')?.click();
    expect(onBackQuickAction).toHaveBeenCalledTimes(2);
    target.querySelector<HTMLButtonElement>('button[aria-label="Exit to diagram"]')?.click();
    expect(onCloseQuickActions).toHaveBeenCalledOnce();

    await unmount(component);
  });

  it('shows an isolated element and returns to the original diagram', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onBackQuickAction = vi.fn();
    const component = mount(FindPathActions, {
      target,
      props: {
        isolateMode: { status: 'showing-isolate', elementId: 'shop/api', elementTitle: 'API' },
        onBackQuickAction
      }
    });
    await tick();

    expect(target.querySelector('[aria-label="Isolate mode"]')).not.toBeNull();
    expect(target.textContent).toContain('Isolated: API');
    target.querySelector<HTMLButtonElement>('button[aria-label="Back to diagram"]')?.click();
    expect(onBackQuickAction).toHaveBeenCalledOnce();

    await unmount(component);
  });

  it('shows a drill-down result and returns to the original diagram', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onBackQuickAction = vi.fn();
    const onCloseQuickActions = vi.fn();
    const component = mount(FindPathActions, {
      target,
      props: {
        isolateMode: { status: 'showing-drill-down', elementId: 'shop/api', elementTitle: 'API' },
        onBackQuickAction,
        onCloseQuickActions
      }
    });
    await tick();

    expect(target.querySelector('[aria-label="Drill down mode"]')).not.toBeNull();
    expect(target.textContent).toContain('Drill down: API');
    target.querySelector<HTMLButtonElement>('button[aria-label="Back to diagram"]')?.click();
    expect(onBackQuickAction).toHaveBeenCalledOnce();
    target.querySelector<HTMLButtonElement>('button[aria-label="Exit to diagram"]')?.click();
    expect(onCloseQuickActions).toHaveBeenCalledOnce();

    await unmount(component);
  });

  it('shows a deployment result and returns to the original diagram', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onBackQuickAction = vi.fn();
    const onCloseQuickActions = vi.fn();
    const component = mount(FindPathActions, {
      target,
      props: {
        deploymentMode: {
          status: 'showing-deployment', elementId: 'shop/api', elementTitle: 'API', environment: 'eu',
          focusElementIds: ['shop/api']
        },
        onBackQuickAction,
        onCloseQuickActions
      }
    });
    await tick();

    expect(target.querySelector('[aria-label="Deployment mode"]')).not.toBeNull();
    expect(target.textContent).toContain('Deployment: API · eu');
    target.querySelector<HTMLButtonElement>('button[aria-label="Back to diagram"]')?.click();
    expect(onBackQuickAction).toHaveBeenCalledOnce();
    target.querySelector<HTMLButtonElement>('button[aria-label="Exit to diagram"]')?.click();
    expect(onCloseQuickActions).toHaveBeenCalledOnce();

    await unmount(component);
  });
});
