import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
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

test('left drag pans the embedded diagram and keeps ordinary clicks working', { timeout: 15_000 }, async (t) => {
  const html = await htmlExport();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 720, height: 560 } });
  page.setDefaultTimeout(3000);
  await page.route(exportUrl, (route) => route.fulfill({ contentType: 'text/html', body: html }));
  await page.route(parentUrl, (route) => route.fulfill({ contentType: 'text/html', body: `
    <iframe src="${exportUrl}" width="500" height="330" title="Architecture"></iframe>
  ` }));
  await page.goto(parentUrl);

  const frame = page.frameLocator('iframe');
  const pane = frame.locator('.preview-pane');
  const svg = pane.locator('svg');
  await frame.getByRole('button', { name: 'Actual size' }).click();
  await svg.evaluate((node) => {
    node.setAttribute('data-clicks', '0');
    node.addEventListener('click', () => node.setAttribute('data-clicks', String(Number(node.getAttribute('data-clicks')) + 1)));
  });
  const embeddedBox = await pane.boundingBox();
  assert(embeddedBox);
  const x = embeddedBox.x + embeddedBox.width / 2;
  const y = embeddedBox.y + embeddedBox.height / 2;
  await page.mouse.click(x, y);
  assert.equal(await svg.getAttribute('data-clicks'), '1');
  await drag(page, x, y);
  assert.deepEqual(await pane.evaluate((node) => [node.scrollLeft, node.scrollTop]), [52, 68]);
  assert.equal(await svg.getAttribute('data-clicks'), '1');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 2, y + 1);
  await page.mouse.up();
  assert.deepEqual(await pane.evaluate((node) => [node.scrollLeft, node.scrollTop]), [52, 68]);
  assert.equal(await svg.getAttribute('data-clicks'), '2');

  await page.goto(exportUrl);
  const standalonePane = page.locator('.preview-pane');
  const standaloneSvg = standalonePane.locator('svg');
  await page.getByRole('button', { name: 'Actual size' }).click();
  const box = await standalonePane.boundingBox();
  assert(box);
  await drag(page, box.x + box.width / 2, box.y + box.height / 2);
  assert.deepEqual(await standalonePane.evaluate((node) => [node.scrollLeft, node.scrollTop]), [0, 0]);
  const width = (await standaloneSvg.boundingBox()).width;
  await standalonePane.hover();
  await page.mouse.wheel(0, -120);
  await page.waitForFunction((previous) => document.querySelector('.preview-pane svg').getBoundingClientRect().width > previous, width);
});

async function drag(page, x, y) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 52, y - 68, { steps: 4 });
  await page.mouse.up();
}

test('the embed dialog prefills the hosted file URL and leaves local exports blank', { timeout: 15_000 }, async (t) => {
  const html = await htmlExport();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.setDefaultTimeout(3000);
  const currentUrl = `${exportUrl}?version=2&mode=full`;
  await page.route((url) => url.href === currentUrl, (route) => route.fulfill({ contentType: 'text/html', body: html }));
  await page.goto(currentUrl);

  const button = page.locator('button[aria-label="Embed diagram"]');
  await button.click();
  assert.equal(await button.getAttribute('data-tooltip'), 'Embed diagram');
  assert.equal(await button.locator('.codicon-code').count(), 1);
  const dialog = page.getByRole('dialog', { name: 'Embed diagram' });
  assert.equal(await dialog.evaluate((node) => node.matches(':modal')), true);
  assert.match(await dialog.evaluate((node) => getComputedStyle(node, '::backdrop').backdropFilter), /blur\(/);
  const url = dialog.getByRole('textbox', { name: 'HTML file URL' });
  const copy = dialog.getByRole('button', { name: 'Copy code' });
  const output = dialog.getByRole('textbox', { name: 'Embed code' });
  assert.equal(await url.evaluate((node) => node === document.activeElement), true);
  assert.equal(await url.inputValue(), currentUrl);
  assert.equal(await copy.isEnabled(), true);
  assert.match(await output.inputValue(), /src="https:\/\/diagram\.example\.test\/architecture\.html\?version=2&amp;mode=full"/);
  await url.fill('file:///some/local/diagram.html');
  assert.equal(await copy.isDisabled(), true);

  const hostedFile = `${exportUrl}?version=3&mode=full`;
  await url.fill(hostedFile);
  const code = await output.inputValue();
  assert.match(code, /&amp;mode=full/);
  await copy.click();
  await dialog.getByRole('status').filter({ hasText: 'Embed code copied' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), code);
  assert.equal(await page.evaluate((markup) => new DOMParser().parseFromString(markup, 'text/html').querySelector('iframe').src, code), hostedFile);

  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await button.evaluate((node) => node === document.activeElement), true);
  await button.click();
  assert.equal(await url.inputValue(), hostedFile);

  const directory = await mkdtemp(join(tmpdir(), 'archinsight-html-embed-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const localFile = join(directory, 'architecture.html');
  await writeFile(localFile, html);
  await page.goto(pathToFileURL(localFile).href);
  await button.click();
  assert.equal(await url.inputValue(), '');
  assert.equal(await output.inputValue(), '');
  assert.equal(await copy.isDisabled(), true);
});
