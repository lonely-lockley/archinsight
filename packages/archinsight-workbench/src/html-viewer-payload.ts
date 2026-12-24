import type { FlowSequenceDiagram, RenderTheme } from '@insight/language/diagram-viewer-runtime';
import type { HtmlDiagramModel } from './html-diagram-model.js';

export const htmlBundleSchemaVersion = 'archinsight-html-bundle.v1' as const;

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
  readonly iconIdsByElement: Readonly<Record<string, string>>;
  readonly iconAssets: Readonly<Record<string, string>>;
  readonly model?: HtmlDiagramModel;
}
