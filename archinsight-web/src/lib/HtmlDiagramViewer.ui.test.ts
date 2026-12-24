// @vitest-environment happy-dom

import { mount, tick, unmount } from 'svelte';
import { describe, expect, it } from 'vitest';
import HtmlDiagramViewer from '@archinsight/workbench/html-diagram-viewer';

describe('HTML diagram viewer', () => {
  it('uses the workbench viewer while omitting source-code and navigation capabilities', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(HtmlDiagramViewer, {
      target,
      props: {
        payload: {
          schemaVersion: 'archinsight-html-bundle.v1',
          title: 'Architecture',
          theme: 'dark',
          diagram: {
            kind: 'graph',
            svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
          },
          flows: [],
          iconIdsByElement: {},
          iconAssets: {},
        },
        renderDot: async () => '<svg></svg>',
      },
    });
    await tick();

    expect(target.querySelector('.workspace-theme')?.getAttribute('data-render-theme')).toBe('dark');
    expect(target.querySelector('[aria-label="View query preset"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="C1 System landscape view"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="C2 Containers view"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="Diagram actions"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="Refresh actions"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="Edit query"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="Editor view mode"]')).toBeNull();
    expect(target.querySelector('[aria-label^="Go to declaration"]')).toBeNull();

    await unmount(component);
    target.remove();
  });
});
