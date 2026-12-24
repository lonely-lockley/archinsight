import type { FlowSequenceDiagram, RenderTheme } from '@insight/language/diagram-viewer-runtime';
import type { HtmlDiagramModel } from './html-diagram-model.js';

export const htmlBundleSchemaVersion = 'archinsight-html-bundle.v2' as const;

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
  readonly flows: readonly FlowSequenceDiagram[];
  readonly iconIdsByElement: Readonly<Record<string, string>>;
  readonly iconAssets: Readonly<Record<string, string>>;
  readonly model?: HtmlDiagramModel;
}

export async function encodeHtmlViewerPayload(payload: HtmlDiagramBundlePayload): Promise<string> {
  const json = new Blob([JSON.stringify(payload)]);
  const compressed = json.stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
  const chunkSize = 8192;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export async function decodeHtmlViewerPayload(encoded: string): Promise<HtmlDiagramBundlePayload> {
  const bytes = Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0));
  const decompressed = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const payload = JSON.parse(await new Response(decompressed).text()) as HtmlDiagramBundlePayload | null;
  if (payload?.schemaVersion !== htmlBundleSchemaVersion) {
    throw new Error(`Unsupported Archinsight HTML bundle schema '${String(payload?.schemaVersion)}'`);
  }
  return payload;
}
