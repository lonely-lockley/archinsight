import { describe, expect, it } from 'vitest';
import { flowSequenceMermaid } from '@archinsight/workbench/flow-sequence-mermaid';
import { createFlowSequenceRenderer } from '@archinsight/workbench/flow-sequence-renderer';
import type { FlowSequenceDiagram } from '@insight/language';

const diagram: FlowSequenceDiagram = {
  id: 'checkout',
  title: 'Checkout',
  sourceIdentity: 'checkout-flow.ai',
  participants: [
    participant('customer', 'Customer', 'local', 'Actor'),
    participant('api', 'API: public', 'imported', 'Service'),
    participant('worker', 'Worker', 'imported', 'Service'),
    participant('ghost', 'Ghost', 'unresolved', 'Element')
  ],
  steps: [
    step('one', 1, 'customer', 'api', 'submit', false, 'local'),
    step('two', 2, 'api', 'worker', 'process', false, 'matched'),
    step('three', 3, 'worker', 'api', 'completed', true, 'missing'),
    step('four', 4, 'api', 'worker', 'retry', false, 'ambiguous'),
    step('five', 5, 'api', 'ghost', 'lookup', false, 'unresolved')
  ]
};

describe('flow sequence renderer', () => {
  it('serializes source order, exact traversal direction, async arrows, and drift states', () => {
    const source = flowSequenceMermaid(diagram);

    expect(source).toContain('actor p1 as Customer');
    expect(source).toContain('participant p2 as API#58; public');
    expect(source).toContain('p3-)p2: completed [missing wire]');
    expect(source).toContain('p2->>p3: retry [ambiguous wire]');
    expect(source).toContain('p2->>p4: lookup [unresolved participant]');
    expect(source.indexOf('submit')).toBeLessThan(source.indexOf('process'));
  });

  it('rejects a step whose endpoint is absent from the source-faithful participant list', () => {
    expect(() => flowSequenceMermaid({
      ...diagram,
      steps: [step('broken', 1, 'missing', 'api', 'broken', false, 'matched')]
    })).toThrow("Flow step 'broken' references a participant outside the diagram");
  });

  it.each(['light', 'dark'] as const)('renders a standalone %s SVG without Graphviz', async (theme) => {
    const renderer = await createFlowSequenceRenderer({ theme });
    const result = await renderer.render({ diagram, renderId: `flow-sequence-${theme}` });

    expect(result.source).toBe(flowSequenceMermaid(diagram));
    expect(result.svg).toContain('<svg');
    expect(result.svg).toContain('Customer');
    expect(result.svg).toContain('completed');
  });
});

function participant(
  id: string,
  label: string,
  kind: 'imported' | 'local' | 'unresolved',
  type: string
) {
  return { id, localId: id, label, kind, type, attributes: {} } as const;
}

function step(
  id: string,
  ordinal: number,
  source: string,
  target: string,
  label: string,
  asynchronous: boolean,
  conformance: 'matched' | 'missing' | 'ambiguous' | 'local' | 'unresolved'
) {
  return {
    id,
    ordinal,
    source,
    target,
    label,
    type: asynchronous ? 'AsyncWire' : 'SyncWire',
    operator: asynchronous ? '~>' : '->',
    authoredOperator: asynchronous ? '<~' : '->',
    traversalDirection: source === 'worker' ? 'reverse' : 'forward',
    asynchronous,
    conformance,
    matchedEdgeIds: [],
    attributes: {}
  } as const;
}
