// @vitest-environment happy-dom

import FlowPicker from '@archinsight/workbench/flow-picker-component';
import type { FlowSequenceDiagram } from '@insight/language';
import { mount, tick, unmount } from 'svelte';
import { describe, expect, it, vi } from 'vitest';

const flows: readonly FlowSequenceDiagram[] = [
  { id: 'checkout', title: 'Checkout', description: 'Place an order', sourceIdentity: 'checkout.ai', participants: [], steps: [] },
  { id: 'refund', title: 'Refund', sourceIdentity: 'refund.ai', participants: [], steps: [] }
];

describe('FlowPicker', () => {
  it('filters flows, starts playback, and opens the flow source', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onSelect = vi.fn();
    const onOpenSource = vi.fn();
    const component = mount(FlowPicker, { target, props: { flows, onSelect, onOpenSource } });
    await tick();

    const filter = target.querySelector<HTMLInputElement>('input[aria-label="Filter flows"]')!;
    filter.value = 'refund';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(target.querySelectorAll('[role="option"]')).toHaveLength(1);

    target.querySelector<HTMLButtonElement>('[role="option"]')?.click();
    expect(onSelect).toHaveBeenCalledWith('refund');
    const source = target.querySelector<HTMLButtonElement>('button[aria-label="Go to Refund flow source"]');
    expect(source?.textContent?.trim()).toBe('⌘');
    source?.click();
    expect(onOpenSource).toHaveBeenCalledWith('refund');

    await unmount(component);
    target.remove();
  });
});
