import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { InsightLanguageService, flowClassToken, type FlowSequenceDiagram } from '@insight/language';
import { createHtmlDiagramBundle, type HtmlDiagramBundlePayload } from '@archinsight/workbench/html-bundle';
import { decodeHtmlViewerPayload } from '@archinsight/workbench/html-viewer-payload';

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

function compressedPayload(html: string): string {
  const encoded = /<script id="archinsight-bundle-payload" type="application\/octet-stream" data-encoding="gzip-base64">([A-Za-z0-9+/=]+)<\/script>/u.exec(html)?.[1];
  if (encoded === undefined) throw new Error('Missing compressed HTML bundle payload');
  return encoded;
}

function payload(html: string): HtmlDiagramBundlePayload {
  return JSON.parse(gunzipSync(Buffer.from(compressedPayload(html), 'base64')).toString('utf8'));
}

describe('self-contained HTML diagram bundle', () => {
  it('is deterministic, self-contained, versioned, and binds CSP to its static runtime', async () => {
    const input = {
      title: 'Архитектура 🧭 </script><script>alert(1)</script>',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>Safe</title></svg>',
      theme: 'dark' as const,
      sourceIdentity: 'architecture.ai',
      scope: { view: 'c2', missing: undefined },
    };

    const first = await createHtmlDiagramBundle(input);
    const second = await createHtmlDiagramBundle(input);

    expect(first).toBe(second);
    expect(first).toMatch(/^<!doctype html>/u);
    expect(first).not.toContain('<script>alert(1)</script>');
    expect(first).not.toMatch(/<(?:script|link)[^>]+src=/iu);
    expect(first).toContain("connect-src 'none'");
    expect(payload(first)).toMatchObject({
      schemaVersion: 'archinsight-html-bundle.v2',
      title: input.title,
      diagram: { kind: 'graph', sourceIdentity: 'architecture.ai', scope: { view: 'c2' } },
    });
    await expect(decodeHtmlViewerPayload(compressedPayload(first))).resolves.toEqual(payload(first));

    const runtime = /<script>([\s\S]*?)<\/script>\s*<\/body>/u.exec(first)?.[1];
    const cspHash = /script-src 'sha256-([^']+)'/u.exec(first)?.[1];
    expect(runtime).toBeDefined();
    expect(runtime).not.toContain('process.env.NODE_ENV');
    expect(cspHash).toBe(createHash('sha256').update(runtime!).digest('base64'));
  });

  it('rejects invalid gzip data and unsupported decoded payload versions', async () => {
    await expect(decodeHtmlViewerPayload(btoa('not gzip data'))).rejects.toThrow();
    const obsolete = gzipSync(JSON.stringify({ schemaVersion: 'archinsight-html-bundle.v1' })).toString('base64');
    await expect(decodeHtmlViewerPayload(obsolete)).rejects.toThrow('Unsupported Archinsight HTML bundle schema');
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

    const decoded = payload(html);
    expect(compressedPayload(html).length).toBeLessThan(JSON.stringify(decoded).length);
    expect(decoded.model).toMatchObject({
      scope: { context: 'shop', tab: 'architecture.ai', view: 'c1' },
      result: { graph: { nodes: expect.any(Array), relations: expect.any(Array) } },
    });
    expect(Object.keys(decoded.iconAssets)).toEqual(['postgresql']);
    expect(decoded.iconIdsByElement).toEqual({ 'shop/database': 'postgresql' });
    expect(decoded.iconAssets.postgresql).toMatch(/^<svg\b/u);
    expect(html).not.toContain('"aarch64"');
    expect(html).toContain('id="archinsight-viewer"');
    expect(html).not.toContain('id="archinsight-view-controls"');
    expect(html).toContain('--color-primary: #36d074');
    expect(html).toContain('--color-primary: #247f49');
    expect(html).not.toContain('id="archinsight-scope"');
    expect(html).not.toContain('id="archinsight-info"');
  });

  it('bundles flow playback data and referenced flows without rendering sequence SVGs', async () => {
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

    expect(payload(html).flows).toEqual([referenced, visible]);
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
      diagram: { kind: 'flow-sequence', activeFlowId: 'active', svg: expect.stringContaining('<title>Sequence</title>') },
    });
    expect(payload(html).flows).toEqual([active]);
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
