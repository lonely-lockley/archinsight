// @vitest-environment happy-dom

import { mount, tick, unmount } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import HtmlDiagramViewer from '@archinsight/workbench/html-diagram-viewer';
import { htmlBundleSchemaVersion } from '@archinsight/workbench/html-viewer-payload';
import { buildLanguageSnapshotResultFromSources, coreLanguageSnapshot, linkProject, renderIdentity } from '@insight/language';

describe('HTML diagram viewer', () => {
  it('uses the workbench viewer with controls suited to offline exports', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(HtmlDiagramViewer, {
      target,
      props: {
        payload: {
          schemaVersion: htmlBundleSchemaVersion,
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
    expect(target.querySelector('button[aria-label="Refresh"]')).toBeNull();
    expect(target.querySelector('[aria-label="Edit query"]')).toBeNull();
    expect(target.querySelector('[aria-label="Editor view mode"]')).toBeNull();
    expect(target.querySelector('[aria-label^="Go to declaration"]')).toBeNull();

    await unmount(component);
    target.remove();
  });

  it('lets the user copy an embed link and select it manually if the clipboard is blocked', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const component = mount(HtmlDiagramViewer, {
      target,
      props: {
        payload: {
          schemaVersion: htmlBundleSchemaVersion,
          title: 'Architecture',
          theme: 'dark',
          diagram: { kind: 'graph', svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
          flows: [],
          iconIdsByElement: {},
          iconAssets: {},
        },
        renderDot: async () => '<svg></svg>',
      },
    });
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Clipboard blocked'));
    try {
      await tick();
      const button = target.querySelector<HTMLButtonElement>('[aria-label="Embed diagram"]')!;
      expect(button.getAttribute('data-tooltip')).toBe('Embed diagram');
      button.click();
      await tick();
      const dialog = target.querySelector('dialog')!;
      expect(dialog.open).toBe(true);
      const input = dialog.querySelector('input')!;
      const copy = [...dialog.querySelectorAll('button')].find((item) => item.textContent === 'Copy code')!;
      expect(input.value).toBe(window.location.href);
      expect(copy.disabled).toBe(false);
      const setUrl = async (value: string) => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await tick();
      };
      await setUrl('file:///tmp/diagram.html');
      expect(copy.disabled).toBe(true);
      expect(dialog.textContent).toContain('Enter an HTTP or HTTPS URL');
      await setUrl('http://www.example.org/example.html?view=c1&foo=bar');
      expect(copy.disabled).toBe(false);
      const output = dialog.querySelector('textarea')!;
      expect(output.value).toContain('src="http://www.example.org/example.html?view=c1&amp;foo=bar"');
      copy.click();
      await vi.waitFor(() => expect(dialog.textContent).toContain('Embed code copied.'));
      expect(clipboard).toHaveBeenLastCalledWith(output.value);

      copy.click();
      await vi.waitFor(() => expect(dialog.textContent).toContain('Copy the selected code manually.'));
      expect(output.selectionEnd - output.selectionStart).toBe(output.value.length);
      dialog.querySelector<HTMLButtonElement>('button')!.click();
      expect(dialog.open).toBe(false);
    } finally {
      clipboard.mockRestore();
      await unmount(component);
      target.remove();
    }
  });

  it('opens only the environment picker belonging to the deployment action that was clicked', async () => {
    const { snapshot } = buildLanguageSnapshotResultFromSources([
      { sourceName: 'definitions.ai', source: 'define type AppEnvironment of Environment\n    Compute compute\n' },
    ], [coreLanguageSnapshot]);
    const analysis = linkProject({ snapshot, sources: [
      ...['eu', 'us'].map((region) => ({
        sourceName: `${region}.ai`,
        source: `environment ${region}\n\ndeployment production\n    compute:\n        compute node\n`,
      })),
      { sourceName: 'shop.ai', source: `context shop

deploymentProfile multiRegion
    appliesTo:
        production from eu
        production from us
    runsOn compute

system storefront
    service api
        name = API
        deployment:
            uses multiRegion
` },
    ] });
    expect(analysis.diagnostics.filter(({ level }) => level === 'ERROR')).toEqual([]);
    const target = document.createElement('div');
    document.body.append(target);
    const originalBBox = SVGGElement.prototype.getBBox;
    SVGGElement.prototype.getBBox = () => new DOMRect(10, 10, 80, 40);
    const component = mount(HtmlDiagramViewer, {
      target,
      props: {
        payload: {
          schemaVersion: htmlBundleSchemaVersion,
          title: 'Shop',
          theme: 'dark',
          diagram: {
            kind: 'graph',
            svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">
              <g id="${renderIdentity('node', ['shop/api'])}" class="node">
                <rect x="10" y="10" width="80" height="40" />
              </g>
            </svg>`,
          },
          flows: [],
          iconIdsByElement: {},
          iconAssets: {},
          model: {
            result: { ...analysis, graph: analysis.graph.snapshot() },
            scope: { context: 'shop', tab: 'shop.ai', view: 'c2' },
          },
        },
        renderDot: async () => '<svg></svg>',
      },
    });

    const pickers = () => target.querySelectorAll<HTMLElement>('[aria-label="Select deployment environment"]');
    const d2 = [...target.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'D2')!;
    try {
      const quickActions = await vi.waitFor(() => {
        const button = target.querySelector<HTMLButtonElement>('[aria-label="Quick actions for API"]');
        expect(button).not.toBeNull();
        return button!;
      });
      quickActions.click();
      await tick();
      const showDeployment = target.querySelector<HTMLButtonElement>('[aria-label="Show deployment"]');
      expect(showDeployment).not.toBeNull();
      showDeployment!.click();
      await vi.waitFor(() => expect(pickers()[0]).toBeDefined());

      expect(pickers()).toHaveLength(1);
      expect(pickers()[0]?.closest('.quick-actions-overlay')).not.toBeNull();
      expect(d2.getAttribute('aria-expanded')).toBe('false');
      pickers()[0]?.querySelector<HTMLButtonElement>('.environment-close')!.click();
      await tick();

      d2.click();
      await tick();
      expect(pickers()).toHaveLength(1);
      expect(pickers()[0]?.closest('.toolbar')).not.toBeNull();
      expect(d2.getAttribute('aria-expanded')).toBe('true');
    } finally {
      await unmount(component);
      SVGGElement.prototype.getBBox = originalBBox;
      target.remove();
    }
  });

  it('replaces the previous diagram with the editor notice for an empty level', async () => {
    const analysis = linkProject({ snapshot: coreLanguageSnapshot, sources: [
      { sourceName: 'shop.ai', source: 'context shop\n\nsystem storefront\n    name = Storefront\n' },
    ] });
    const target = document.createElement('div');
    document.body.append(target);
    const renderDot = vi.fn(async () => '<svg xmlns="http://www.w3.org/2000/svg" id="restored-diagram"></svg>');
    const component = mount(HtmlDiagramViewer, {
      target,
      props: {
        payload: {
          schemaVersion: htmlBundleSchemaVersion,
          title: 'Shop',
          theme: 'dark',
          diagram: { kind: 'graph', svg: '<svg xmlns="http://www.w3.org/2000/svg" id="initial-diagram"></svg>' },
          flows: [],
          iconIdsByElement: {},
          iconAssets: {},
          model: {
            result: { ...analysis, graph: analysis.graph.snapshot() },
            scope: { context: 'shop', tab: 'shop.ai', view: 'c1' },
          },
        },
        renderDot,
      },
    });
    const level = (label: string) => [...target.querySelectorAll<HTMLButtonElement>('.diagram-modes button')]
      .find((button) => button.textContent?.trim() === label)!;
    try {
      await tick();
      expect(target.querySelector('#initial-diagram')).not.toBeNull();
      level('C4').click();
      await vi.waitFor(() => expect(target.textContent).toContain('C4 diagram is empty'));
      expect(level('C4').classList.contains('active-mode')).toBe(true);
      expect(target.querySelector('#initial-diagram')).toBeNull();
      expect(renderDot).not.toHaveBeenCalled();

      level('D2').click();
      await vi.waitFor(() => expect(target.textContent).toContain('No deployment environments are relevant'));
      expect(level('D2').classList.contains('active-mode')).toBe(true);
      expect(renderDot).not.toHaveBeenCalled();

      level('C1').click();
      await vi.waitFor(() => expect(target.querySelector('#restored-diagram')).not.toBeNull());
      expect(target.textContent).not.toContain('diagram is empty');
    } finally {
      await unmount(component);
      target.remove();
    }
  });
});
