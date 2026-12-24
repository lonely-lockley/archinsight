import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { InsightLanguageService, flowClassToken, type FlowSequenceDiagram } from '@insight/language';
import { createHtmlDiagramBundle } from '@archinsight/workbench/html-bundle';

const emptyFlow = (
  id: string,
  body: FlowSequenceDiagram['body'] = undefined,
): FlowSequenceDiagram => ({
  id,
  title: `Flow ${id}`,
  sourceIdentity: `flows/${id}.ai`,
  participants: [],
  steps: [],
  ...(body === undefined ? {} : { body }),
});

function payload(html: string): Record<string, any> {
  const serialized = /<script id="archinsight-bundle-payload" type="application\/json">([\s\S]*?)<\/script>/u.exec(html)?.[1];
  if (serialized === undefined) throw new Error('Missing HTML bundle payload');
  return JSON.parse(serialized) as Record<string, any>;
}

describe('self-contained HTML diagram bundle', () => {
  it('is deterministic, self-contained, versioned, and binds CSP to its static runtime', async () => {
    const input = {
      title: 'Architecture </script><script>alert(1)</script>',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>Safe</title></svg>',
      theme: 'dark' as const,
      sourceIdentity: 'architecture.ai',
      scope: { view: 'c2', missing: undefined },
    };

    const first = await createHtmlDiagramBundle(input);
    const second = await createHtmlDiagramBundle(input);

    expect(first).toBe(second);
    expect(first).toMatch(/^<!doctype html>/u);
    expect(first).toContain('archinsight-html-bundle.v1');
    expect(first).not.toContain('<script>alert(1)</script>');
    expect(first).not.toMatch(/<(?:script|link)[^>]+src=/iu);
    expect(first).toContain("connect-src 'none'");
    expect(payload(first).diagram).toMatchObject({
      kind: 'graph', sourceIdentity: 'architecture.ai', scope: { view: 'c2' },
    });

    const runtime = /<script>([\s\S]*?)<\/script>\s*<\/body>/u.exec(first)?.[1];
    const cspHash = /script-src 'sha256-([^']+)'/u.exec(first)?.[1];
    expect(runtime).toBeDefined();
    expect(runtime).not.toContain('process.env.NODE_ENV');
    expect(cspHash).toBe(createHash('sha256').update(runtime!).digest('base64'));
  });

  it('embeds the linked model for the same C/D views and quick actions as the editor', async () => {
    const analysis = new InsightLanguageService().link({ sources: [{
      sourceName: 'architecture.ai',
      source: `context shop

system api
    name = API
    links:
        -> database

@icon(postgresql)
system database
    name = Database
`,
    }] });
    const html = await createHtmlDiagramBundle({
      title: 'Architecture',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
      theme: 'dark',
      analysis,
      queryScope: { context: 'shop', tab: 'architecture.ai', view: 'c1' },
    });

    expect(payload(html).model).toMatchObject({
      scope: { context: 'shop', tab: 'architecture.ai', view: 'c1' },
      result: { graph: { nodes: expect.any(Array), relations: expect.any(Array) } },
    });
    expect(Object.keys(payload(html).iconAssets)).toEqual(['postgresql']);
    expect(payload(html).iconIdsByElement).toEqual({ 'shop/database': 'postgresql' });
    expect(payload(html).iconAssets.postgresql).toMatch(/^<svg\b/u);
    expect(html).not.toContain('"aarch64"');
    expect(html).toContain('id="archinsight-viewer"');
    expect(html).not.toContain('id="archinsight-view-controls"');
    expect(html).toContain('--color-primary: #36d074');
    expect(html).toContain('--color-primary: #247f49');
    expect(html).not.toContain('id="archinsight-scope"');
    expect(html).not.toContain('id="archinsight-info"');
  });

  it('bundles only flows visible on the graph plus their explicit reference closure', async () => {
    const referenced = emptyFlow('referenced');
    const visible = emptyFlow('visible', [{
      kind: 'reference', id: 'ref-1', targetFlowId: referenced.id,
      title: referenced.title, resolved: true,
    }]);
    const unrelated = emptyFlow('unrelated');
    const html = await createHtmlDiagramBundle({
      title: 'Visible flow',
      svg: `<svg xmlns="http://www.w3.org/2000/svg"><g class="edge ${flowClassToken(visible.id).replaceAll('-', '&#45;')}"><path d="M0 0 L1 1" /></g></svg>`,
      theme: 'light',
      flowDiagrams: [unrelated, referenced, visible],
    });

    expect(payload(html).flows.map((entry: any) => entry.diagram.id)).toEqual(['referenced', 'visible']);
    expect(html).not.toContain('flows/unrelated.ai');
  });

  it('bundles an active standalone sequence even without a graph edge', async () => {
    const active = emptyFlow('active');
    const html = await createHtmlDiagramBundle({
      title: active.title,
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><title>Sequence</title></svg>',
      theme: 'dark',
      kind: 'flow-sequence',
      activeFlowId: active.id,
      flowDiagrams: [active, emptyFlow('other')],
    });

    expect(payload(html)).toMatchObject({
      diagram: { kind: 'flow-sequence', activeFlowId: 'active' },
      flows: [{ diagram: { id: 'active' } }],
    });
  });

  it.each([
    '<svg><script>alert(1)</script></svg>',
    '<svg><g onclick="alert(1)"></g></svg>',
    '<svg><a href="javascript:alert(1)"></a></svg>',
    '<svg><a href=javascript:alert(1)></a></svg>',
    '<svg><image href="https://example.test/x.png" /></svg>',
    '<svg><path style="fill:url(https://example.test/x)" /></svg>',
    '<svg><path fill="u&#114;l(https://example.test/x)" /></svg>',
    '<svg><use href="#shape" /></svg>',
  ])('refuses unsafe SVG: %s', async (svg) => {
    await expect(createHtmlDiagramBundle({ title: 'Unsafe', svg, theme: 'light' }))
      .rejects.toThrow(/HTML export refuses/u);
  });
});
