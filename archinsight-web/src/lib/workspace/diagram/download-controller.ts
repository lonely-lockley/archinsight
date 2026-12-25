import type { DisplayedDiagramArtifact, WorkspaceTab } from '@archinsight/workbench/types';
import { formatQueryTableCsv } from '@insight/language';
import type { FlowSequenceDiagram, LinkProjectResult, QueryScope, RenderTheme } from '@insight/language';
import { createHtmlDiagramBundle } from '@archinsight/workbench/html-bundle';
import { errorMessage } from '../messages/message-controller';
import {
  fileNameWithExtension,
  type DownloadExtension
} from './download';

export type DownloadControllerPorts = {
  activeTab(): WorkspaceTab | undefined;
  canDownloadDiagram(): boolean;
  sanitizeSvg(svg: string): string | undefined;
  svgToPngBlob(svg: string): Promise<Blob>;
  downloadText(fileName: string, content: string, type: string): void;
  downloadBlob(fileName: string, blob: Blob): void;
  error(message: string): void;
};

export type DownloadController = {
  source(): void;
  svg(artifact?: DisplayedDiagramArtifact): void;
  png(artifact?: DisplayedDiagramArtifact): Promise<void>;
  html(artifact: DisplayedDiagramArtifact | undefined, context: HtmlDownloadContext): Promise<void>;
  dot(): void;
  csv(): void;
  json(): void;
};

export type HtmlDownloadContext = {
  readonly title: string;
  readonly theme: RenderTheme;
  readonly sourceIdentity?: string;
  readonly scope?: Readonly<Record<string, string | number | boolean | null | undefined>>;
  readonly flowDiagrams: readonly FlowSequenceDiagram[];
  readonly analysis?: LinkProjectResult;
  readonly queryScope?: QueryScope;
};

export function createDownloadController(ports: DownloadControllerPorts): DownloadController {
  const fileName = (tab: WorkspaceTab, extension: DownloadExtension): string => (
    fileNameWithExtension(tab.title, extension)
  );

  return {
    source() {
      const tab = ports.activeTab();
      if (tab !== undefined) {
        ports.downloadText(fileName(tab, '.ai'), tab.content, 'text/plain;charset=utf-8');
      }
    },

    svg(artifact) {
      const tab = ports.activeTab();
      const svg = artifact === undefined ? tab?.svg : artifact.svg;
      if (svg === undefined || (artifact === undefined && (tab === undefined || !ports.canDownloadDiagram()))) return;
      const sanitized = ports.sanitizeSvg(svg);
      if (!sanitized) {
        ports.error('Download failed: SVG content is invalid');
        return;
      }
      ports.downloadText(fileNameWithExtension(artifact?.fileName ?? tab!.title, '.svg'), sanitized, 'image/svg+xml;charset=utf-8');
    },

    async png(artifact) {
      const tab = ports.activeTab();
      const svg = artifact === undefined ? tab?.svg : artifact.svg;
      if (svg === undefined || (artifact === undefined && (tab === undefined || !ports.canDownloadDiagram()))) return;
      try {
        const sanitized = ports.sanitizeSvg(svg);
        if (!sanitized) throw new Error('SVG content is invalid');
        ports.downloadBlob(fileNameWithExtension(artifact?.fileName ?? tab!.title, '.png'), await ports.svgToPngBlob(sanitized));
      } catch (error) {
        ports.error(`Download failed: ${errorMessage(error)}`);
      }
    },

    async html(artifact, context) {
      const tab = ports.activeTab();
      const svg = artifact === undefined ? tab?.svg : artifact.svg;
      if (svg === undefined || (artifact === undefined && (tab === undefined || !ports.canDownloadDiagram()))) return;
      try {
        const sanitized = ports.sanitizeSvg(svg);
        if (!sanitized) throw new Error('SVG content is invalid');
        const sequenceFlow = artifact?.sequenceFlow;
        const flowDiagrams = sequenceFlow === undefined || context.flowDiagrams.some(({ id }) => id === sequenceFlow.id)
          ? context.flowDiagrams
          : [...context.flowDiagrams, sequenceFlow];
        const html = await createHtmlDiagramBundle({
          title: context.title,
          svg: sanitized,
          theme: context.theme,
          sourceIdentity: context.sourceIdentity,
          scope: context.scope,
          flowDiagrams,
          analysis: context.analysis,
          queryScope: context.queryScope,
          ...(sequenceFlow === undefined ? {} : { kind: 'flow-sequence', activeFlowId: sequenceFlow.id }),
        });
        ports.downloadText(fileNameWithExtension(artifact?.fileName ?? tab!.title, '.html'), html, 'text/html;charset=utf-8');
      } catch (error) {
        ports.error(`Download failed: ${errorMessage(error)}`);
      }
    },

    dot() {
      const tab = ports.activeTab();
      if (tab?.dot !== undefined) {
        ports.downloadText(fileName(tab, '.dot'), tab.dot, 'text/vnd.graphviz;charset=utf-8');
      }
    },

    csv() {
      const tab = ports.activeTab();
      if (tab?.queryResult !== undefined) {
        ports.downloadText(fileName(tab, '.csv'), formatQueryTableCsv(tab.queryResult), 'text/csv;charset=utf-8');
      }
    },

    json() {
      const tab = ports.activeTab();
      if (tab?.queryResult !== undefined) {
        ports.downloadText(fileName(tab, '.json'), `${JSON.stringify(tab.queryResult, null, 2)}\n`, 'application/json;charset=utf-8');
      }
    }
  };
}
