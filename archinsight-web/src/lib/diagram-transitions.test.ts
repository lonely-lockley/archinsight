// @vitest-environment happy-dom

import {
  diagramTransitionSnapshot,
  namespaceSvgIds,
  updateDiagramTransitionHistory,
  type DiagramTransitionSnapshot
} from '@archinsight/workbench/diagram-transitions';
import { describe, expect, it } from 'vitest';

const base = (diagramMode: DiagramTransitionSnapshot['diagramMode'] = 'c1'): DiagramTransitionSnapshot => ({ diagramMode });

describe('diagram transition model', () => {
  it('uses depth motion for ordered logical level changes in both directions', () => {
    const forward = updateDiagramTransitionHistory([base('c1')], base('c2'));
    const backward = updateDiagramTransitionHistory(forward.history, base('c1'));

    expect(forward.transition).toEqual({ kind: 'level', direction: 'forward' });
    expect(backward.transition).toEqual({ kind: 'level', direction: 'backward' });
    expect(backward.history).toEqual([base('c1')]);
  });

  it('keeps distinct quick-action channels and reverses the frame removed by Back', () => {
    const drill = { diagramMode: 'c2', result: { kind: 'drill', anchorId: 'shop' } } as const;
    const isolate = { diagramMode: 'c2', result: { kind: 'isolate', anchorId: 'shop/api' } } as const;
    const drilled = updateDiagramTransitionHistory([base('c2')], drill);
    const isolated = updateDiagramTransitionHistory(drilled.history, isolate);
    const back = updateDiagramTransitionHistory(isolated.history, drill);

    expect(drilled.transition).toEqual({ kind: 'drill', direction: 'forward', anchorIds: ['shop'] });
    expect(isolated.transition).toEqual({ kind: 'isolate', direction: 'forward', anchorIds: ['shop/api'] });
    expect(back.transition).toEqual({ kind: 'isolate', direction: 'backward', anchorIds: ['shop/api'] });
    expect(back.history).toEqual([base('c2'), drill]);
  });

  it('describes path and deployment results from their existing mode metadata', () => {
    const path = diagramTransitionSnapshot(
      'c2',
      { status: 'showing-path', sourceId: 'shop/api', sourceTitle: 'API', targetId: 'shop/db', targetTitle: 'DB', scope: { view: 'c2' } },
      { status: 'idle' },
      { status: 'idle' }
    );
    const deployment = diagramTransitionSnapshot(
      'c2',
      { status: 'idle' },
      { status: 'idle' },
      { status: 'showing-deployment', elementId: 'shop/api', elementTitle: 'API', environment: 'eu', focusElementIds: ['shop/api'] }
    );

    expect(updateDiagramTransitionHistory([base('c2')], path).transition).toEqual({
      kind: 'path', direction: 'forward', anchorIds: ['shop/api', 'shop/db']
    });
    expect(updateDiagramTransitionHistory([base('c2')], deployment).transition).toEqual({
      kind: 'deployment', direction: 'forward', anchorIds: ['shop/api']
    });
  });

  it('namespaces outgoing SVG ids and every local reference without touching navigation links', () => {
    const namespaced = namespaceSvgIds(`
      <svg xmlns="http://www.w3.org/2000/svg">
        <defs><marker id="arrow"><path d="M0 0"/></marker></defs>
        <g id="fff"><path fill="#fff" marker-end="url(#arrow)"/></g>
        <g id="node"/>
        <a href="#node"><text>Local</text></a>
        <a href="insight://goto?source=model.ai&amp;line=1&amp;column=1"><text>Source</text></a>
      </svg>
    `, 'leaving');

    expect(namespaced).toContain('id="leaving-arrow"');
    expect(namespaced).toContain('id="leaving-node"');
    expect(namespaced).toContain('marker-end="url(#leaving-arrow)"');
    expect(namespaced).toContain('fill="#fff"');
    expect(namespaced).toContain('href="#leaving-node"');
    expect(namespaced).toContain('href="insight://goto?source=model.ai&amp;line=1&amp;column=1"');
  });
});
