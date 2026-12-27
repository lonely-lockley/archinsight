import { describe, expect, it, vi } from 'vitest';
import type { VersionedRepository } from '@archinsight/contracts';
import { InsightLanguageService, type ProjectSource, type RenderGraph } from '@insight/language';
import {
  attributeVersionedDiagramDiff,
  buildVersionedDiagramDiff,
  changedDiagramDiffOrigins,
  linkDiagramDiffRevision,
  loadVersionedModelComparison,
  projectVersionedDiagramDiff
} from '@archinsight/workbench/versioned-diagram-diff-service';

const graph = (context: string, title: string): RenderGraph => ({
  context,
  elements: {
    service: {
      id: 'service', context: 'sample', localId: 'service', type: 'System', constructor: 'system',
      sourceIdentity: 'model.ai', baseTypes: ['Element'], attributes: { name: [title] },
      declaration: { sourceName: 'model.ai', line: 1, column: 1 }
    }
  },
  edges: [], groups: [], externalElements: []
});

function repository(): VersionedRepository {
  return {
    catalogueForPath: vi.fn(),
    validatePair: vi.fn(async () => {}),
    readProjectAt: vi.fn(async (revision: string) => [{ sourceName: 'model.ai', source: revision }]),
    attribute: vi.fn(async () => ({ attribution: {}, diagnostics: [] }))
  };
}

describe('versioned diagram diff service', () => {
  it.each(['before', 'after'] as const)('reports the commit with invalid syntax on the %s side', async (invalid) => {
    const repo = repository();
    const revisions = { before: '34831ad', after: '6a2184c' };
    vi.mocked(repo.readProjectAt).mockImplementation(async (revision) => [{
      sourceName: 'model.ai',
      source: revision === revisions[invalid]
        ? 'context shop\n\nsystem {'
        : 'context shop\n\nsystem storefront\n    name = Storefront\n',
    }]);
    const signal = new AbortController().signal;
    const selectGraph = vi.fn(() => graph('shop', 'Storefront'));
    await expect(buildVersionedDiagramDiff({
      repository: repo,
      beforeRevision: revisions.before,
      afterRevision: revisions.after,
      signal,
      buildRevision: (sources, revision) => linkDiagramDiffRevision(revision, signal,
        () => new InsightLanguageService().link({ sources })),
      selectGraph,
    })).rejects.toHaveProperty('message',
      `Commit ${revisions[invalid]} contains syntax errors and could not be linked. The diagram diff could not be built.`);
    expect(selectGraph).not.toHaveBeenCalled();
  });

  it('hides worker failure details and preserves cancellation', async () => {
    const failure = new Error('Worker failed\n    at internal stack frame');
    const link = async () => { throw failure; };
    const operation = new AbortController();
    await expect(linkDiagramDiffRevision('34831ad', operation.signal, link)).rejects.toHaveProperty('message',
      'Commit 34831ad could not be linked. The diagram diff could not be built.');
    operation.abort();
    await expect(linkDiagramDiffRevision('34831ad', operation.signal, link)).rejects.toBe(failure);
  });

  it('reports model errors separately from invalid syntax and allows warnings', async () => {
    const signal = new AbortController().signal;
    const diagnostic = { code: 'UNRESOLVED_REFERENCE', message: 'Unknown element', sourceName: 'model.ai', line: 1, column: 1 };
    await expect(linkDiagramDiffRevision('34831ad', signal, () => ({ diagnostics: [diagnostic] })))
      .rejects.toHaveProperty('message', 'Commit 34831ad contains model errors and could not be linked. The diagram diff could not be built.');
    const valid = { diagnostics: [{ ...diagnostic, level: 'WARNING' as const }] };
    await expect(linkDiagramDiffRevision('34831ad', signal, () => valid)).resolves.toBe(valid);
  });

  it('owns validation, snapshot loading, graph selection and semantic diff construction', async () => {
    const repo = repository();
    const semantic = await buildVersionedDiagramDiff({
      repository: repo,
      beforeRevision: 'before',
      afterRevision: 'after',
      signal: new AbortController().signal,
      buildRevision: (sources: readonly ProjectSource[], revision: string) => ({ sources, revision }),
      selectGraph: (revision) => graph(revision.revision, revision.revision === 'before' ? 'Before' : 'After')
    });

    expect(repo.validatePair).toHaveBeenCalledWith('before', 'after', expect.any(AbortSignal));
    expect(repo.readProjectAt).toHaveBeenCalledTimes(2);
    expect(semantic.diff.elements.service?.status).toBe('changed');
    expect(changedDiagramDiffOrigins(semantic.diff)).toHaveProperty(semantic.diff.elements.service!.changeId);
  });

  it('uses an empty graph when a source exists on only one side and rejects absence on both sides', async () => {
    const repo = repository();
    const options = {
      repository: repo,
      beforeRevision: 'before',
      afterRevision: 'after',
      signal: new AbortController().signal,
      buildRevision: (_sources: readonly ProjectSource[], revision: string) => revision,
    };
    const added = await buildVersionedDiagramDiff({
      ...options,
      selectGraph: (revision: string) => revision === 'after' ? graph('after', 'After') : undefined
    });
    expect(added.diff.elements.service?.status).toBe('added');

    await expect(buildVersionedDiagramDiff({ ...options, selectGraph: () => undefined }))
      .rejects.toThrow('absent from both revisions');
  });

  it('attaches repository attribution to the same semantic diff', async () => {
    const repo = repository();
    const semantic = await buildVersionedDiagramDiff({
      repository: repo,
      beforeRevision: 'before',
      afterRevision: 'after',
      signal: new AbortController().signal,
      buildRevision: (_sources, revision) => revision,
      selectGraph: (revision) => graph(revision, revision === 'before' ? 'Before' : 'After')
    });
    const attributed = await attributeVersionedDiagramDiff(repo, semantic, new AbortController().signal);
    expect(attributed.diff).toBe(semantic.diff);
    expect(attributed.revisions).toEqual({ before: 'before', after: 'after' });
    expect(repo.attribute).toHaveBeenCalledWith(expect.objectContaining({
      before: 'before', after: 'after', origins: changedDiagramDiffOrigins(semantic.diff)
    }), expect.any(AbortSignal));
  });

  it('keeps full revision snapshots independent from repeated view projections', async () => {
    const repo = repository();
    const comparison = await loadVersionedModelComparison({
      repository: repo,
      beforeRevision: 'before',
      afterRevision: 'after',
      signal: new AbortController().signal,
      buildRevision: (sources, revision) => ({ sources, revision })
    });
    const c1 = await projectVersionedDiagramDiff(comparison, (revision) =>
      graph('c1', `${revision.revision}-c1`));
    const c2 = await projectVersionedDiagramDiff(comparison, (revision) =>
      graph('c2', `${revision.revision}-c2`));

    expect(repo.readProjectAt).toHaveBeenCalledTimes(2);
    expect(c1.before).toBe(comparison.before);
    expect(c2.after).toBe(comparison.after);
    expect(c1.diff.beforeContext).toBe('c1');
    expect(c2.diff.beforeContext).toBe('c2');
  });
});
