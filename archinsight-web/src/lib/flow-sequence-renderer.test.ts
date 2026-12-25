import { describe, expect, it } from 'vitest';
import { createFlowSequenceRenderer } from '@archinsight/workbench/flow-sequence-renderer';
import type { FlowSequenceDiagram, FlowSequenceParticipantCard } from '@insight/language';

const diagram: FlowSequenceDiagram = {
  id: 'checkout',
  title: 'Checkout & delivery',
  description: 'Customer checkout interaction',
  sourceIdentity: 'checkout-flow.ai',
  participants: [
    participant('customer', 'Customer', 'local', 'Actor', card('actor', 'Customer', '#08427B', '#2C0B4F', {
      description: 'Places an order'
    })),
    participant('api', 'API: public', 'imported', 'Service', card('service', 'Public API', '#438dd5', '#5A189A', {
      subtitle: 'PostgreSQL 16',
      description: 'Receives checkout requests and validates the incoming order',
      iconId: 'postgresql'
    })),
    participant('worker', 'Worker', 'imported', 'Service', card('service', 'Worker', '#438dd5', '#5A189A', {
      iconId: 'not-an-icon'
    })),
    participant('ghost', 'Ghost', 'unresolved', 'Element')
  ],
  steps: [
    step('one', 1, 'customer', 'api', 'submitCheckout', 'src/CheckoutController.ts', 'Submits checkout', false, 'local'),
    step('two', 2, 'api', 'worker', 'processOrder', 'src/OrderService.ts', undefined, false, 'matched'),
    step('three', 3, 'worker', 'api', 'publishCompleted', 'src/OrderWorker.ts', 'Publishes completion', true, 'missing'),
    step('four', 4, 'api', 'worker', 'retryOrder', 'src/OrderService.ts', undefined, false, 'ambiguous'),
    step('five', 5, 'api', 'ghost', 'lookupGhost', 'src/GhostClient.ts', undefined, false, 'unresolved'),
    step('six', 6, 'worker', 'worker', 'persistOrder', 'src/OrderWorker.ts', undefined, false, 'matched')
  ]
};

describe('flow sequence renderer', () => {
  it.each([
    ['light', '#08427B', '#438dd5', '#b0b4b8'],
    ['dark', '#2C0B4F', '#5A189A', '#68747a']
  ] as const)('renders native %s SVG with model cards above and below every lifeline', async (theme, actorFill, serviceFill, lifelineStroke) => {
    const renderer = await createFlowSequenceRenderer({ theme });
    const { svg } = await renderer.render({ diagram, renderId: `flow sequence ${theme}` });

    expect(svg).toContain('<svg');
    expect(svg).toContain('Checkout &amp; delivery');
    expect(svg).toContain('Customer checkout interaction');
    expect(svg).toContain(`fill="${theme === 'light' ? '#f4f4f4' : '#2e2e2e'}" stroke="none"`);
    expect(svg).toContain('font-family="Times,serif"');
    expect(svg).toContain('id="flow-participant-customer-top"');
    expect(svg).toContain('id="flow-participant-customer-bottom"');
    expect(svg).toContain('data-flow-participant-id="customer"');
    expect(svg).toContain(`fill="${actorFill}"`);
    expect(svg).toContain(`fill="${serviceFill}"`);
    expect(svg).toContain('{actor}');
    expect(svg).toContain('Public API');
    expect(svg).toContain('[ PostgreSQL 16 ]');
    expect(svg).toContain('Receives checkout');
    expect(svg.match(/aria-label="postgresql icon"/g)).toHaveLength(2);
    expect(svg).toContain('class="flow-sequence-participant-icon"');
    expect(svg).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(svg).toMatch(/id="flow-participant-customer-top"[^>]*><path d="M/);
    expect(svg).toContain(`class="flow-sequence-lifeline"`);
    expect(svg).toContain(`class="flow-sequence-lifeline" x1=`);
    expect(svg).toContain(`stroke="${lifelineStroke}" stroke-width="1" stroke-dasharray="5 5"`);
    expect(svg).toContain('class="flow-sequence-step flow-sequence-step-missing flow-sequence-step-async"');
    expect(svg).toContain('class="flow-sequence-step-title"');
    expect(svg).toContain('font-weight="bold" font-size="12"');
    expect(svg).toContain('1. submitCheckout');
    expect(svg).toContain('[ src/CheckoutController.ts ]');
    expect(svg).toContain('Submits checkout');
    expect(svg).toContain('3. publishCompleted');
    expect(svg).toContain('[ src/OrderWorker.ts ]');
    expect(svg).not.toContain('[missing wire]');
    expect(svg).not.toContain('[ambiguous wire]');
    expect(svg).not.toContain('[unresolved participant]');
    expect(svg).toContain('id="flow-step-six"');
    expect(svg).toMatch(/id="flow-step-six"[\s\S]*?<path d="M \d+(?:\.\d+)? \d+(?:\.\d+)? H/);
    expect(svg).toContain('marker-end="url(#flow-sequence-' + theme + '-warning-async-arrow)"');
    expect(svg.indexOf('1. submitCheckout')).toBeLessThan(svg.indexOf('2. processOrder'));
  });

  it('rejects a step whose endpoint is absent from the source-faithful participant list', async () => {
    const renderer = await createFlowSequenceRenderer({ theme: 'light' });
    await expect(renderer.render({
      diagram: {
        ...diagram,
        steps: [step('broken', 1, 'missing', 'api', 'broken', 'src/Broken.ts', undefined, false, 'matched')]
      },
      renderId: 'broken'
    })).rejects.toThrow("Flow step 'broken' references a participant outside the diagram");
  });

  it('renders an empty source-faithful flow without synthetic participants', async () => {
    const renderer = await createFlowSequenceRenderer({ theme: 'light' });
    const { svg } = await renderer.render({
      diagram: { id: 'empty', title: 'Empty', sourceIdentity: 'empty.ai', participants: [], steps: [] },
      renderId: ''
    });

    expect(svg).toContain('id="flow-sequence"');
    expect(svg).not.toContain('flow-sequence-participant-top');
    expect(svg).not.toContain('flow-sequence-description');
  });

  it('prefixes remote operation titles with the authored technology', async () => {
    const renderer = await createFlowSequenceRenderer({ theme: 'light' });
    const steps = diagram.steps.map((item, index) => {
      if (index === 0) return { ...item, attributes: { ...item.attributes, technology: ['HTTP'] } };
      if (index === 2) return { ...item, attributes: { ...item.attributes, technology: ['Kafka'] } };
      if (index === 3) return { ...item, attributes: { ...item.attributes, technology: ['gRPC'] } };
      return item;
    });
    const { svg } = await renderer.render({ diagram: { ...diagram, steps }, renderId: 'transports' });

    expect(svg).toContain('>1. HTTP submitCheckout</text>');
    expect(svg).toContain('>2. processOrder</text>');
    expect(svg).toContain('>3. Kafka publishCompleted</text>');
    expect(svg).toContain('>4. gRPC retryOrder</text>');
  });

  it('orders lifelines left to right by interaction direction and keeps request/reply cycles together', async () => {
    const renderer = await createFlowSequenceRenderer({ theme: 'light' });
    const participants = [
      participant('parser', 'Parser', 'imported', 'Component'),
      participant('linker', 'Linker', 'imported', 'Component'),
      participant('query', 'Query', 'imported', 'Component'),
      participant('cli', 'CLI runtime', 'local', 'Component'),
      participant('developer', 'Developer', 'local', 'Actor'),
      participant('git', 'Git', 'local', 'Component'),
      participant('diff', 'Diff engine', 'local', 'Component'),
      participant('dot', 'DOT renderer', 'local', 'Component'),
      participant('graphviz', 'Graphviz', 'local', 'Component')
    ];
    const { svg } = await renderer.render({
      diagram: {
        id: 'diff', title: 'Diff', sourceIdentity: 'diff.ai', participants,
        steps: [
          step('one', 1, 'developer', 'cli', 'runDiff', 'commands.ts', undefined, false, 'local'),
          step('two', 2, 'cli', 'git', 'loadRevision', 'commands.ts', undefined, false, 'local'),
          step('three', 3, 'cli', 'parser', 'parse', 'commands.ts', undefined, false, 'local'),
          step('four', 4, 'cli', 'linker', 'link', 'project-runtime.ts', undefined, false, 'local'),
          step('five', 5, 'cli', 'query', 'query', 'commands.ts', undefined, false, 'local'),
          step('six', 6, 'cli', 'diff', 'buildDiff', 'diff-service.ts', undefined, false, 'local'),
          step('seven', 7, 'diff', 'git', 'attribute', 'diff-service.ts', undefined, false, 'local'),
          step('eight', 8, 'diff', 'dot', 'renderDot', 'commands.ts', undefined, false, 'local'),
          step('nine', 9, 'diff', 'graphviz', 'renderSvg', 'commands.ts', undefined, false, 'local'),
          step('ten', 10, 'cli', 'developer', 'writeDiff', 'commands.ts', undefined, false, 'local')
        ]
      },
      renderId: 'diff'
    });

    const topCardPosition = (id: string) => svg.indexOf(`id="flow-participant-${id}-top"`);
    const expected = ['developer', 'cli', 'parser', 'linker', 'query', 'diff', 'git', 'dot', 'graphviz'];
    const positions = expected.map(topCardPosition);
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
  });

  it('renders an authored reply as a dashed line with an open arrowhead', async () => {
    const renderer = await createFlowSequenceRenderer({ theme: 'light' });
    const { svg } = await renderer.render({
      diagram: {
        id: 'reply',
        title: 'Reply',
        sourceIdentity: 'reply.ai',
        participants: [
          participant('caller', 'Caller', 'local', 'Component'),
          participant('callee', 'Callee', 'local', 'Component')
        ],
        steps: [
          step('request', 1, 'caller', 'callee', 'load', 'service.ts', undefined, false, 'local'),
          step('response', 2, 'callee', 'caller', undefined, undefined, 'Returns the result', false, 'local', '<-')
        ]
      },
      renderId: 'reply'
    });

    const response = /<g id="flow-step-response"[\s\S]*?<\/g>/u.exec(svg)?.[0];
    expect(response).toContain('flow-sequence-step-reply');
    expect(response).toContain('Returns the result');
    expect(response).toContain('<tspan font-weight="bold">2.</tspan><tspan> Returns the result</tspan>');
    expect(response).toContain('stroke-dasharray="5 4"');
    expect(response).toContain('marker-end="url(#reply-reply-arrow)"');
    expect(response).not.toContain('flow-sequence-step-title');
    expect(response).not.toContain('flow-sequence-step-source');
  });

  it('renders arbitrarily nested groups, loops, conditions, and leaf flow references', async () => {
    const renderer = await createFlowSequenceRenderer({ theme: 'light' });
    const { svg } = await renderer.render({
      diagram: {
        ...diagram,
        body: [{
          kind: 'condition', id: 'outer-condition', branches: [{
            kind: 'if', id: 'has-session', label: 'Session exists', body: [{
              kind: 'group', id: 'load-project', label: 'Load project', body: [{
                kind: 'loop', id: 'each-source', label: 'For each source', body: [
                  { kind: 'interaction', stepId: 'one' },
                  {
                    kind: 'condition', id: 'nested-condition', branches: [
                      { kind: 'if', id: 'needs-worker', label: 'Worker is required', body: [{ kind: 'interaction', stepId: 'two' }] },
                      {
                        kind: 'else-if', id: 'needs-login', label: 'Login is required', body: [{
                          kind: 'reference', id: 'login-reference', targetFlowId: 'login', title: 'OIDC login', resolved: true,
                          declaration: { sourceName: 'flows/oidc login.ai', line: 3, column: 1 }
                        }]
                      },
                      { kind: 'else', id: 'fallback', label: '', body: [{ kind: 'reference', id: 'missing-reference', targetFlowId: 'missing', title: 'missing', resolved: false }] }
                    ]
                  }
                ]
              }]
            }]
          }, {
            kind: 'else', id: 'no-session', label: '', body: [
              { kind: 'reference', id: 'session-reference', targetFlowId: 'login', title: 'OIDC login', resolved: true },
              {
                kind: 'reference', id: 'render-fallback-reference', targetFlowId: 'render-fallback',
                title: 'Fall back to server-side rendering', resolved: true,
                declaration: { sourceName: 'flows/render-fallback.ai', line: 1, column: 1 }
              }
            ]
          }]
        }]
      },
      renderId: 'nested'
    });

    expect(svg).not.toContain('id="flow-frame-outer-condition"');
    expect(svg).not.toContain('flow-sequence-frame-condition');
    expect(svg).toMatch(/id="flow-condition-outer-condition" class="flow-sequence-condition"><rect /);
    expect(svg).toMatch(/id="flow-condition-nested-condition" class="flow-sequence-condition"><rect /);
    expect(svg).toContain('id="flow-condition-branch-has-session"');
    expect(svg).toContain('id="flow-condition-branch-no-session"');
    expect(svg).toContain('class="flow-sequence-frame flow-sequence-frame-group"');
    expect(svg).toContain('group: Load project');
    expect(svg).toContain('class="flow-sequence-frame flow-sequence-frame-loop"');
    expect(svg).toContain('loop: For each source');
    expect(svg).toContain('if: Session exists');
    expect(svg).toContain('else if: Login is required');
    expect(svg).toContain('id="flow-reference-login-reference"');
    expect(svg).toContain('ref: OIDC login');
    expect(svg).toContain('href="insight://goto?source=flows%2Foidc%20login.ai&amp;line=3&amp;column=1"');
    expect(svg).toContain('id="flow-reference-render-fallback-reference"');
    expect(svg).toContain('ref: Fall back to server-side rendering');
    expect(svg).toContain('href="insight://goto?source=flows%2Frender-fallback.ai&amp;line=1&amp;column=1"');
    expect(svg).toContain('<title>Go to declaration</title>');
    expect(svg.match(/insight:\/\/goto/gu)).toHaveLength(2);
    expect(svg).toContain('flow-sequence-reference-unresolved');
    expect(svg).not.toContain('>condition<');
    const firstBranch = /<g id="flow-condition-branch-has-session"[\s\S]*?<\/g>/u.exec(svg)?.[0];
    const elseIfBranch = /<g id="flow-condition-branch-needs-login"[\s\S]*?<\/g>/u.exec(svg)?.[0];
    expect(firstBranch).not.toContain('<line');
    expect(elseIfBranch).toContain('<line');
    expect(svg.indexOf('1. submitCheckout')).toBeLessThan(svg.indexOf('2. processOrder'));
  });
});

function participant(
  id: string,
  label: string,
  kind: 'imported' | 'local' | 'unresolved',
  type: string,
  cardValue?: FlowSequenceParticipantCard
) {
  return {
    id,
    localId: id,
    label,
    kind,
    type,
    attributes: {},
    ...(cardValue === undefined ? {} : { card: cardValue })
  } as const;
}

function card(
  title: string,
  name: string,
  lightFill: string,
  darkFill: string,
  extra: Pick<FlowSequenceParticipantCard, 'subtitle' | 'description' | 'iconId'> = {}
): FlowSequenceParticipantCard {
  return {
    title,
    name,
    ...extra,
    light: { fill: lightFill, stroke: '#f4f4f4', text: '#f4f4f4' },
    dark: { fill: darkFill, stroke: '#2e2e2e', text: '#f4f4f4' }
  };
}

function step(
  id: string,
  ordinal: number,
  source: string,
  target: string,
  codeSymbol: string | undefined,
  codeSource: string | undefined,
  description: string | undefined,
  asynchronous: boolean,
  conformance: 'matched' | 'missing' | 'ambiguous' | 'local' | 'deployment' | 'unresolved',
  authoredOperator: '->' | '<-' | '~>' | '<~' = asynchronous ? '<~' : '->'
) {
  return {
    id,
    ordinal,
    source,
    target,
    label: codeSymbol ?? '',
    ...(codeSymbol === undefined ? {} : { codeSymbol }),
    ...(codeSource === undefined ? {} : { codeSource }),
    ...(description === undefined ? {} : { description }),
    type: asynchronous ? 'AsyncWire' : 'SyncWire',
    operator: asynchronous ? '~>' : '->',
    authoredOperator,
    traversalDirection: source === 'worker' ? 'reverse' : 'forward',
    asynchronous,
    conformance,
    matchedEdgeIds: [],
    attributes: {
      ...(codeSymbol === undefined ? {} : { codeSymbol: [codeSymbol] }),
      ...(codeSource === undefined ? {} : { codeSource: [codeSource] }),
      ...(description === undefined ? {} : { description: [description] })
    }
  } as const;
}
