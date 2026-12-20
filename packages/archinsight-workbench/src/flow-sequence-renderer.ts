import { sequence } from '@mermaid-js/diagram-sequence';
import { createMermaid } from '@mermaid-js/mermaid-base';
import type { FlowSequenceDiagram } from '@insight/language';
import { flowSequenceMermaid } from './flow-sequence-mermaid.js';

export interface FlowSequenceRendererOptions {
  readonly theme: 'light' | 'dark';
}

export interface FlowSequenceRenderRequest {
  readonly diagram: FlowSequenceDiagram;
  readonly renderId: string;
}

export interface FlowSequenceRenderResult {
  readonly source: string;
  readonly svg: string;
}

export interface FlowSequenceRenderer {
  render(request: FlowSequenceRenderRequest): Promise<FlowSequenceRenderResult>;
}

export async function createFlowSequenceRenderer(
  options: FlowSequenceRendererOptions,
): Promise<FlowSequenceRenderer> {
  const mermaid = createMermaid();
  await mermaid.registerPlugins([sequence], { lazyLoad: false });
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: options.theme === 'dark' ? 'dark' : 'default',
    sequence: {
      mirrorActors: false,
      showSequenceNumbers: true
    }
  });
  return {
    async render({ diagram, renderId }) {
      const source = flowSequenceMermaid(diagram);
      const { svg } = await mermaid.render(renderId, source);
      return { source, svg };
    }
  };
}
