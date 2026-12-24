import { describe, expect, it, vi } from 'vitest';
import { InsightLanguageService } from '@insight/language';
import { createDiagramViewerController } from '@archinsight/workbench/diagram-viewer-controller';

const analysis = new InsightLanguageService().link({ sources: [{
  sourceName: 'architecture.ai',
  source: `context shop

system api
    name = API
    links:
        -> database

system database
    name = Database
`,
}] });

describe('diagram viewer controller', () => {
  it('uses the editor view catalogue and keeps transient quick actions in one state machine', async () => {
    const renderGraph = vi.fn(async (graph: { readonly elements: Readonly<Record<string, unknown>> }) => (
      `<svg data-elements="${Object.keys(graph.elements).length}"></svg>`
    ));
    const controller = createDiagramViewerController({
      result: analysis,
      initial: {
        svg: '<svg data-initial="true"></svg>',
        scope: { context: 'shop', tab: 'architecture.ai', view: 'c1' },
        view: 'c1',
      },
      renderGraph,
    });
    const snapshots = [controller.snapshot()];
    const unsubscribe = controller.subscribe((snapshot) => snapshots.push(snapshot));

    expect(controller.stableViews().map(({ shortLabel }) => shortLabel))
      .toEqual(['All', 'C1', 'C2', 'C3', 'C4', 'D1', 'D2']);
    await expect(controller.selectView('c1')).resolves.toEqual({ kind: 'rendered' });
    expect(controller.snapshot()).toMatchObject({
      frame: { view: 'c1', scope: { context: 'shop', tab: 'architecture.ai', view: 'c1' } },
      canBack: false,
    });
    const c1Query = controller.stableViews().find(({ id }) => id === 'c1')!.query;
    await expect(controller.selectQuery(c1Query)).resolves.toEqual({ kind: 'rendered' });
    expect(controller.snapshot().frame.view).toBeUndefined();
    await expect(controller.selectQuery('not a valid query')).resolves.toEqual({ kind: 'ignored' });

    const api = analysis.elements.find(({ localId }) => localId === 'api')!;
    const database = analysis.elements.find(({ localId }) => localId === 'database')!;
    expect(controller.quickActions(api.id).map(({ id }) => id)).toEqual(expect.arrayContaining(['isolate', 'find-path']));

    await expect(controller.execute('isolate', api.id)).resolves.toEqual({ kind: 'rendered' });
    expect(controller.snapshot().canBack).toBe(true);
    expect(controller.back()).toBe(true);
    expect(controller.snapshot().canBack).toBe(false);

    await expect(controller.execute('find-path', api.id)).resolves.toEqual({ kind: 'selecting-path' });
    expect(controller.snapshot().findPathMode.status).toBe('selecting-target');
    await expect(controller.selectPathTarget(database.id)).resolves.toEqual({ kind: 'rendered' });
    expect(controller.snapshot().findPathMode.status).toBe('showing-path');
    await expect(controller.reversePath()).resolves.toEqual({ kind: 'rendered' });
    expect(controller.close()).toBe(true);
    expect(controller.snapshot().findPathMode.status).toBe('idle');
    expect(renderGraph).toHaveBeenCalled();
    expect(snapshots.some(({ loading }) => loading)).toBe(true);

    unsubscribe();
  });

  it('ignores unavailable operations without changing the displayed frame', async () => {
    const controller = createDiagramViewerController({
      result: analysis,
      initial: { svg: '<svg></svg>', scope: { context: 'shop' } },
      renderGraph: async () => '<svg></svg>',
    });

    await expect(controller.selectView('c2')).resolves.toEqual({ kind: 'ignored' });
    await expect(controller.execute('diff', 'missing')).resolves.toEqual({ kind: 'ignored' });
    await expect(controller.selectPathTarget('missing')).resolves.toEqual({ kind: 'ignored' });
    await expect(controller.reversePath()).resolves.toEqual({ kind: 'ignored' });
    expect(controller.back()).toBe(false);
    expect(controller.close()).toBe(false);
  });
});
