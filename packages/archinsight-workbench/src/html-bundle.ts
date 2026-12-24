import {
  type FlowSequenceBodyItem,
  type FlowSequenceDiagram,
  type RenderTheme,
} from '@insight/language';
import { parseFlowClassToken } from '@insight/language/flow-render-identity';
import { htmlViewerRuntime, htmlViewerRuntimeSha256 } from './generated/html-viewer-runtime';

export const htmlBundleSchemaVersion = 'archinsight-html-bundle.v1' as const;

export interface HtmlDiagramBundleInput {
  readonly title: string;
  readonly svg: string;
  readonly theme: RenderTheme;
  readonly kind?: 'graph' | 'flow-sequence';
  readonly sourceIdentity?: string;
  readonly scope?: Readonly<Record<string, string | number | boolean | null | undefined>>;
  readonly flowDiagrams?: readonly FlowSequenceDiagram[];
  readonly activeFlowId?: string;
}

export interface HtmlDiagramBundlePayload {
  readonly schemaVersion: typeof htmlBundleSchemaVersion;
  readonly title: string;
  readonly theme: RenderTheme;
  readonly diagram: {
    readonly kind: 'graph' | 'flow-sequence';
    readonly svg: string;
    readonly sourceIdentity?: string;
    readonly scope?: Readonly<Record<string, string | number | boolean | null>>;
    readonly activeFlowId?: string;
  };
  readonly flows: readonly {
    readonly diagram: FlowSequenceDiagram;
    readonly svg: string;
  }[];
}

export async function createHtmlDiagramBundle(input: HtmlDiagramBundleInput): Promise<string> {
  const diagramSvg = normalizeBundledSvg(input.svg);
  assertSafeBundledSvg(diagramSvg);
  const flows = bundledFlows(input);
  const renderedFlows = flows.length === 0
    ? []
    : await renderBundledFlows(flows, input.theme);
  const scope = Object.fromEntries(Object.entries(input.scope ?? {})
    .filter((entry): entry is [string, string | number | boolean | null] => entry[1] !== undefined));
  const payload: HtmlDiagramBundlePayload = {
    schemaVersion: htmlBundleSchemaVersion,
    title: input.title,
    theme: input.theme,
    diagram: {
      kind: input.kind ?? 'graph',
      svg: diagramSvg,
      ...(input.sourceIdentity === undefined ? {} : { sourceIdentity: input.sourceIdentity }),
      ...(Object.keys(scope).length === 0 ? {} : { scope }),
      ...(input.activeFlowId === undefined ? {} : { activeFlowId: input.activeFlowId }),
    },
    flows: renderedFlows,
  };
  const serializedPayload = JSON.stringify(payload).replace(/[<>&\u2028\u2029]/g, (character) => ({
    '<': '\\u003c',
    '>': '\\u003e',
    '&': '\\u0026',
    '\u2028': '\\u2028',
    '\u2029': '\\u2029',
  })[character]!);
  const title = escapeHtml(input.title);
  const theme = input.theme === 'light' ? 'light' : 'dark';
  return `<!doctype html>
<html lang="en" data-theme="${theme}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${htmlViewerRuntimeSha256}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
  <meta name="referrer" content="no-referrer">
  <title>${title}</title>
  <style>${viewerCss}</style>
</head>
<body>
  <header class="viewer-header">
    <button id="archinsight-sequence-back" class="subtle" type="button" hidden aria-label="Back to previous diagram">← Back</button>
    <div class="viewer-heading">
      <h1 id="archinsight-title">${title}</h1>
      <p id="archinsight-scope"></p>
    </div>
    <nav class="viewer-controls" aria-label="Diagram view controls">
      <button type="button" data-viewer-action="zoom-out" aria-label="Zoom out" title="Zoom out">−</button>
      <button type="button" data-viewer-action="zoom-in" aria-label="Zoom in" title="Zoom in">+</button>
      <button type="button" data-viewer-action="fit" aria-label="Fit to viewport" title="Fit to viewport">Fit</button>
      <button type="button" data-viewer-action="reset" aria-label="Actual size" title="Actual size">1:1</button>
      <button type="button" data-viewer-action="fullscreen" aria-label="Toggle fullscreen" title="Toggle fullscreen">Fullscreen</button>
    </nav>
  </header>
  <main id="archinsight-viewport" class="viewer-viewport" tabindex="0" aria-label="Interactive architecture diagram">
    <div id="archinsight-canvas" class="viewer-canvas">
      <div id="archinsight-diagram" class="viewer-diagram"></div>
    </div>
  </main>
  <section id="archinsight-playback" class="floating-panel playback" hidden aria-label="Flow playback controls">
    <strong id="archinsight-playback-title"></strong>
    <button type="button" data-viewer-action="flow-previous" aria-label="Previous visible step">←</button>
    <button type="button" data-viewer-action="flow-toggle" aria-label="Pause flow">Pause</button>
    <button type="button" data-viewer-action="flow-next" aria-label="Next visible step">→</button>
    <button type="button" data-viewer-action="flow-sequence" aria-label="Open bundled sequence diagram">Sequence</button>
    <button type="button" data-viewer-action="flow-close" aria-label="Close flow playback">×</button>
  </section>
  <section id="archinsight-flow-picker" class="floating-panel flow-picker" hidden aria-label="Flows using this relationship">
    <div class="panel-heading"><strong>Flows using this relationship</strong><button type="button" data-viewer-action="picker-close" aria-label="Close flow list">×</button></div>
    <input id="archinsight-flow-search" type="search" placeholder="Search flows" autocomplete="off" aria-label="Search flows">
    <div id="archinsight-flow-list" class="flow-list"></div>
  </section>
  <section id="archinsight-info" class="floating-panel info-panel" hidden aria-live="polite">
    <div class="panel-heading"><strong id="archinsight-info-title"></strong><button type="button" data-viewer-action="info-close" aria-label="Close details">×</button></div>
    <p id="archinsight-info-body"></p>
  </section>
  <script id="archinsight-bundle-payload" type="application/json">${serializedPayload}</script>
  <script>${htmlViewerRuntime}</script>
</body>
</html>
`;
}

async function renderBundledFlows(
  flows: readonly FlowSequenceDiagram[],
  theme: RenderTheme,
): Promise<HtmlDiagramBundlePayload['flows']> {
  const { createFlowSequenceRenderer } = await import('./flow-sequence-renderer');
  const renderer = await createFlowSequenceRenderer({ theme });
  return Promise.all(flows.map(async (diagram, index) => {
    const { svg } = await renderer.render({ diagram, renderId: `html-flow-${index + 1}` });
    assertSafeBundledSvg(svg);
    return { diagram, svg };
  }));
}

export function assertSafeBundledSvg(svg: string): void {
  if (!/^\s*<svg\b/i.test(svg) || !/<\/svg>\s*$/i.test(svg)) throw new Error('HTML export requires one complete SVG document');
  if (/<!DOCTYPE|<!ENTITY/i.test(svg)) throw new Error('HTML export refuses SVG document declarations and entities');
  const forbidden = /<\/?(?:script|style|foreignObject|iframe|object|embed|audio|video|canvas|image|use|link|meta|base)\b/i.exec(svg);
  if (forbidden !== null) throw new Error(`HTML export refuses unsafe SVG element '${forbidden[0]}'`);
  for (const tag of svg.matchAll(/<[^!?][^>]*>/g)) {
    const decodedTag = decodeSvgAttribute(tag[0]);
    if (/\son[a-z0-9_-]+\s*=/i.test(decodedTag)) throw new Error('HTML export refuses SVG event handlers');
    if (/\s(?:href|xlink:href|src|style)\s*=\s*(?!["'])/i.test(decodedTag)) {
      throw new Error('HTML export refuses unquoted SVG URL and style attributes');
    }
    for (const attribute of decodedTag.matchAll(/\s(?:href|xlink:href|src)\s*=\s*(["'])(.*?)\1/gi)) {
      const value = attribute[2]?.trim() ?? '';
      if (value.length > 0 && !value.startsWith('#') && !value.startsWith('insight://goto?')) {
        throw new Error(`HTML export refuses external SVG URL '${value}'`);
      }
    }
    for (const style of decodedTag.matchAll(/\sstyle\s*=\s*(["'])(.*?)\1/gi)) {
      const value = style[2] ?? '';
      if (/&[a-z][a-z0-9]+;|expression\s*\(|@import|url\s*\((?!\s*['"]?#)/i.test(value)) {
        throw new Error('HTML export refuses executable or external SVG styles');
      }
    }
  }
  for (const reference of decodeSvgAttribute(svg).matchAll(/url\s*\((.*?)\)/gi)) {
    if (!/^\s*['"]?#[A-Za-z_][\w:.-]*['"]?\s*$/.test(reference[1] ?? '')) {
      throw new Error('HTML export refuses external SVG paint references');
    }
  }
}

function normalizeBundledSvg(svg: string): string {
  return svg
    .replace(/^\s*<\?xml[^?]*\?>\s*/i, '')
    .replace(/^\s*<!DOCTYPE\s+svg[\s\S]*?>\s*/i, '')
    .replace(/^(?:\s*<!--[\s\S]*?-->\s*)+/, '')
    .trim();
}

function bundledFlows(input: HtmlDiagramBundleInput): readonly FlowSequenceDiagram[] {
  const byId = new Map((input.flowDiagrams ?? []).map((flow) => [flow.id, flow]));
  const included = new Set<string>();
  if (input.activeFlowId !== undefined) included.add(input.activeFlowId);
  for (const classes of input.svg.matchAll(/\bclass\s*=\s*(["'])(.*?)\1/gi)) {
    for (const token of decodeSvgAttribute(classes[2] ?? '').split(/\s+/)) {
      const flowId = parseFlowClassToken(token);
      if (flowId !== undefined) included.add(flowId);
    }
  }
  const pending = [...included];
  while (pending.length > 0) {
    const flowId = pending.shift()!;
    const flow = byId.get(flowId);
    if (flow === undefined) continue;
    for (const reference of flowReferences(flow.body ?? [])) {
      if (included.has(reference) || !byId.has(reference)) continue;
      included.add(reference);
      pending.push(reference);
    }
  }
  return [...included].sort((left, right) => left.localeCompare(right))
    .flatMap((flowId) => byId.get(flowId) ?? []);
}

function decodeSvgAttribute(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#([0-9]+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&(amp|quot|apos|lt|gt);/g, (_, entity: string) => ({
      amp: '&', quot: '"', apos: "'", lt: '<', gt: '>',
    })[entity]!);
}

function flowReferences(body: readonly FlowSequenceBodyItem[]): readonly string[] {
  const references: string[] = [];
  const visit = (items: readonly FlowSequenceBodyItem[]): void => {
    for (const item of items) {
      if (item.kind === 'reference') references.push(item.targetFlowId);
      if (item.kind === 'group' || item.kind === 'loop') visit(item.body);
      if (item.kind === 'condition') for (const branch of item.branches) visit(branch.body);
    }
  };
  visit(body);
  return references;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

const viewerCss = String.raw`
:root { color-scheme: dark; --bg: #2e2e2e; --panel: #252525; --panel-glass: rgb(37 37 37 / 88%); --fg: #eeeeee; --muted: #b8b8b8; --border: #5b6468; --accent: #f2cc60; --focus: #66ccff; }
:root[data-theme="light"] { color-scheme: light; --bg: #f4f4f4; --panel: #ffffff; --panel-glass: rgb(255 255 255 / 90%); --fg: #202020; --muted: #5f6368; --border: #b0b4b8; --accent: #9a6b00; --focus: #0067c0; }
* { box-sizing: border-box; }
html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; background: var(--bg); color: var(--fg); font-family: Carlito, Arial, sans-serif; }
body { display: grid; grid-template-rows: auto minmax(0, 1fr); }
[hidden] { display: none !important; }
button, input { font: inherit; color: inherit; }
button { min-height: 30px; border: 1px solid var(--border); border-radius: 5px; background: var(--panel); padding: 4px 9px; cursor: pointer; }
button:hover { border-color: var(--focus); }
button:focus-visible, input:focus-visible, .viewer-viewport:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.viewer-header { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 8px 12px; border-bottom: 1px solid var(--border); background: var(--panel); z-index: 20; }
.viewer-heading { min-width: 0; flex: 1; }
h1 { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; }
#archinsight-scope { margin: 2px 0 0; color: var(--muted); font-size: 11px; }
.viewer-controls { display: flex; gap: 5px; }
.subtle { background: transparent; }
.viewer-viewport { position: relative; overflow: hidden; min-width: 0; min-height: 0; touch-action: none; cursor: grab; }
.viewer-viewport.is-panning { cursor: grabbing; }
.viewer-canvas { position: absolute; inset: 0 auto auto 0; transform-origin: 0 0; will-change: transform; }
.viewer-diagram { display: block; }
.viewer-diagram svg { display: block; max-width: none; max-height: none; }
.viewer-diagram g.edge[class*="archinsight-flow-"] { cursor: pointer; }
.viewer-diagram g.node, .viewer-diagram g.cluster, .viewer-diagram g.flow-sequence-participant, .viewer-diagram .archinsight-bundled-reference { cursor: pointer; }
.viewer-diagram .archinsight-offline-selected > path, .viewer-diagram .archinsight-offline-selected > polygon, .viewer-diagram .archinsight-offline-selected > ellipse, .viewer-diagram .archinsight-offline-selected > rect { filter: drop-shadow(0 0 4px var(--focus)); }
.floating-panel { position: fixed; z-index: 30; border: 1px solid var(--border); border-radius: 7px; background: var(--panel-glass); box-shadow: 0 8px 30px rgb(0 0 0 / 28%); backdrop-filter: blur(7px); }
.playback { left: 50%; bottom: 18px; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; max-width: min(760px, calc(100vw - 32px)); padding: 7px; }
.playback strong { max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 6px; }
.flow-picker { right: 16px; top: 68px; width: min(380px, calc(100vw - 32px)); max-height: min(560px, calc(100vh - 88px)); padding: 10px; }
.panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.flow-picker input { width: 100%; margin: 8px 0; border: 1px solid var(--border); border-radius: 5px; background: var(--bg); padding: 7px 9px; }
.flow-list { display: grid; gap: 5px; max-height: 440px; overflow: auto; overscroll-behavior: contain; }
.flow-option { display: grid; gap: 2px; width: 100%; text-align: left; padding: 8px; }
.flow-option span, .flow-option small { color: var(--muted); }
.flow-option span { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
.empty-message { color: var(--muted); text-align: center; }
.info-panel { left: 16px; bottom: 16px; width: min(440px, calc(100vw - 32px)); padding: 10px; }
.info-panel p { margin: 8px 0 0; color: var(--muted); overflow-wrap: anywhere; }
.archinsight-flow-dot { fill: var(--accent); stroke: var(--bg); stroke-width: 2px; filter: drop-shadow(0 0 5px var(--accent)); pointer-events: none; }
.archinsight-flow-token-label { fill: var(--bg); font: 700 8px Carlito, Arial, sans-serif; pointer-events: none; }
g.archinsight-flow-participant > path:not(.archinsight-edge-hit-target), g.archinsight-flow-participant > polygon { filter: drop-shadow(0 0 6px var(--accent)); }
g.archinsight-flow-step-active > path:not(.archinsight-edge-hit-target), g.archinsight-flow-step-active > polygon { filter: drop-shadow(0 0 9px var(--accent)); }
.archinsight-flow-step-label { pointer-events: none; }
.archinsight-flow-step-label-glass { width: 100%; height: 100%; border: 1px solid var(--accent); border-radius: 4px; background: color-mix(in srgb, var(--bg) 68%, transparent); backdrop-filter: blur(5px); }
.archinsight-flow-step-label-text { fill: var(--fg); font: 9px Carlito, Arial, sans-serif; }
.archinsight-flow-step-label-title { fill: var(--accent); font-size: 10px; font-weight: 700; }
@media (max-width: 720px) { .viewer-header { align-items: flex-start; flex-wrap: wrap; } .viewer-controls { width: 100%; overflow-x: auto; } .playback strong { display: none; } }
@media (prefers-reduced-motion: reduce) { .viewer-canvas { will-change: auto; } }
`;
