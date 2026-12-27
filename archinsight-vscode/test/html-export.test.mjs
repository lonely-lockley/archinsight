import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-chromium';

const exportUrl = 'https://diagram.example.test/architecture.html';
const parentUrl = 'https://article.example.test/';

async function htmlExport() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../../packages/archinsight-workbench/src/html-bundle.ts', import.meta.url))],
    bundle: true, platform: 'node', format: 'esm', write: false,
  });
  const { createHtmlDiagramBundle } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
  return createHtmlDiagramBundle({
    title: 'Architecture',
    theme: 'dark',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="700" viewBox="0 0 900 700"><rect width="900" height="700" fill="#252525"/></svg>',
  });
}

test('a zoomed HTML export in a cross-origin frame leaves ordinary wheel scrolling to the article', { timeout: 15_000 }, async (t) => {
  const html = await htmlExport();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  await page.route(exportUrl, (route) => route.fulfill({ contentType: 'text/html', body: html }));
  await page.route(parentUrl, (route) => route.fulfill({ contentType: 'text/html', body: `
    <iframe src="${exportUrl}" width="500" height="330" title="Architecture"></iframe>
    <div style="height: 1800px">Article content</div>
  ` }));
  await page.goto(parentUrl);

  const frame = page.frameLocator('iframe');
  const pane = frame.locator('.preview-pane');
  const diagram = pane.locator('svg');
  await frame.getByRole('button', { name: 'Actual size' }).click();
  await pane.hover();
  await page.waitForFunction(() => window.scrollY === 0);
  assert(await pane.evaluate((node) => node.scrollHeight > node.clientHeight));
  await page.mouse.wheel(0, 96);
  await page.waitForFunction(() => window.scrollY > 0);
  assert.equal(await pane.evaluate((node) => node.scrollTop), 0);

  await pane.hover();
  const beforeScroll = await page.evaluate(() => window.scrollY);
  const diagramFrame = page.frame({ url: exportUrl });
  assert(diagramFrame);
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 40);
  await page.keyboard.up('Shift');
  await diagramFrame.waitForFunction(() => document.querySelector('.preview-pane').scrollTop > 0);
  assert.equal(await page.evaluate(() => window.scrollY), beforeScroll);

  const beforeZoom = (await diagram.boundingBox()).width;
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -180);
  await page.keyboard.up('Control');
  await diagramFrame.waitForFunction(
    (previousWidth) => document.querySelector('.preview-pane svg').getBoundingClientRect().width > previousWidth,
    beforeZoom,
  );
  assert.equal(await page.evaluate(() => window.scrollY), beforeScroll);
});
