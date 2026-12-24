import {
  type FlowSequenceBodyItem,
  type FlowSequenceDiagram,
  type LinkProjectResult,
  type QueryScope,
  type RenderTheme,
} from '@insight/language';
import { parseFlowClassToken } from '@insight/language/flow-render-identity';
import { htmlViewerCss, htmlViewerRuntime, htmlViewerRuntimeSha256 } from './generated/html-viewer-runtime.js';
import { portableHtmlDiagramModel } from './html-diagram-model.js';
import {
  htmlBundleSchemaVersion,
  type HtmlDiagramBundlePayload,
} from './html-viewer-payload.js';

export { htmlBundleSchemaVersion } from './html-viewer-payload.js';
export type { HtmlDiagramBundlePayload } from './html-viewer-payload.js';

export interface HtmlDiagramBundleInput {
  readonly title: string;
  readonly svg: string;
  readonly theme: RenderTheme;
  readonly kind?: 'graph' | 'flow-sequence';
  readonly sourceIdentity?: string;
  readonly scope?: Readonly<Record<string, string | number | boolean | null | undefined>>;
  readonly flowDiagrams?: readonly FlowSequenceDiagram[];
  readonly activeFlowId?: string;
  readonly analysis?: LinkProjectResult;
  readonly queryScope?: QueryScope;
}

export async function createHtmlDiagramBundle(input: HtmlDiagramBundleInput): Promise<string> {
  const diagramSvg = normalizeBundledSvg(input.svg);
  assertSafeBundledSvg(diagramSvg);
  const flows = bundledFlows(input);
  const [renderedFlows, bundledIcons] = await Promise.all([
    flows.length === 0 ? [] : renderBundledFlows(flows, input.theme),
    bundledTechnologyIconAssets(input.analysis),
  ]);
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
    iconIdsByElement: bundledIcons.byElement,
    iconAssets: bundledIcons.assets,
    ...(input.analysis === undefined || input.queryScope === undefined
      ? {}
      : { model: portableHtmlDiagramModel(input.analysis, input.queryScope) }),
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
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${htmlViewerRuntimeSha256}' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
  <meta name="referrer" content="no-referrer">
  <title>${title}</title>
  <style>${htmlViewerCss}</style>
</head>
<body>
  <main id="archinsight-viewer"></main>
  <script id="archinsight-bundle-payload" type="application/json">${serializedPayload}</script>
  <script>${htmlViewerRuntime}</script>
</body>
</html>
`;
}

async function bundledTechnologyIconAssets(
  analysis: LinkProjectResult | undefined,
): Promise<{
  readonly byElement: Readonly<Record<string, string>>;
  readonly assets: Readonly<Record<string, string>>;
}> {
  if (analysis === undefined) return { byElement: {}, assets: {} };
  const { loadTechnologyIconSvg, resolveExplicitIcon, resolveTechnologyIcon } = await import('@archinsight/icons');
  const byElement: Record<string, string> = {};
  for (const element of analysis.elements) {
    const explicit = element.annotations?.find(({ name }) => name === 'icon');
    if (explicit !== undefined) {
      const resolution = resolveExplicitIcon(explicit.value ?? '');
      if (resolution.status === 'resolved') byElement[element.id] = resolution.id;
      continue;
    }
    const resolution = resolveTechnologyIcon(element.attributes.technology ?? []);
    if (resolution !== undefined) byElement[element.id] = resolution.id;
  }
  const assets = Object.fromEntries(await Promise.all([...new Set(Object.values(byElement))].sort().map(async (iconId) => {
    const asset = await loadTechnologyIconSvg(iconId);
    if (asset === undefined) throw new Error(`Technology icon '${iconId}' is unavailable`);
    return [iconId, asset] as const;
  })));
  return { byElement, assets };
}

async function renderBundledFlows(
  flows: readonly FlowSequenceDiagram[],
  theme: RenderTheme,
): Promise<HtmlDiagramBundlePayload['flows']> {
  const { createFlowSequenceRenderer } = await import('./flow-sequence-renderer.js');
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
