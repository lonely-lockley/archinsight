import { build } from 'esbuild';
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadTechnologyIconSvg, technologyIconCatalog } from '../../packages/archinsight-icons/src/index.js';

for (const output of [
  'dist/extension.cjs',
  'dist/html-bundle-host.cjs',
  'dist/project-analysis-worker.cjs',
  'dist/project-source-parser-worker.cjs',
  'dist/diagram-viz-worker.cjs',
  'dist/diagram-viz-worker.mjs',
  'dist/diagram-chunks',
  'dist/icon-assets',
  'dist/licenses',
]) rmSync(output, { recursive: true, force: true });

const shared = {
  bundle: true,
  platform: 'node',
  preserveSymlinks: true,
  outdir: 'dist',
  external: ['vscode', '@viz-js/viz'],
  alias: {
    // Package-local file dependencies otherwise give each workspace package
    // its own copy of the complete language runtime in the extension bundle.
    '@insight/language/diagram-runtime': path.resolve('../packages/insight-language/src/diagram-runtime.ts'),
    '@insight/language/diagram-viewer-runtime': path.resolve('../packages/insight-language/src/diagram-viewer-runtime.ts'),
    '@insight/language/flow-render-identity': path.resolve('../packages/insight-language/src/flow-render-identity.ts'),
    '@insight/language/indexed-graph-runtime': path.resolve('../packages/insight-language/src/indexed-graph-runtime.ts'),
    '@insight/language': path.resolve('../packages/insight-language/src/index.ts'),
    '@insight/language/node-parallel-parser': path.resolve('../packages/insight-language/src/node-parallel-parser.ts'),
    '@insight/language/query-result-format': path.resolve('../packages/insight-language/src/query-result-format.ts'),
  },
};

await build({
  ...shared,
  entryPoints: {
    extension: 'src/extension.ts',
    'html-bundle-host': '../packages/archinsight-workbench/src/html-bundle.ts',
    'project-analysis-worker': 'src/project-analysis-worker.ts',
    'project-source-parser-worker': '../packages/insight-language/src/node-parallel-parser-worker.ts',
  },
  format: 'cjs',
  entryNames: '[name]',
  outExtension: { '.js': '.cjs' },
});

await build({
  ...shared,
  entryPoints: ['src/diagram-viz-worker.ts'],
  format: 'esm',
  splitting: true,
  entryNames: '[name]',
  chunkNames: 'diagram-chunks/[name]-[hash]',
  outExtension: { '.js': '.mjs' },
  alias: {
    ...shared.alias,
    '@archinsight/icons': path.resolve('../packages/archinsight-icons/src/index.js'),
  },
});

const targetAssets = path.resolve('dist/icon-assets');
mkdirSync(targetAssets, { recursive: true });
for (const { id } of technologyIconCatalog()) {
  const svg = await loadTechnologyIconSvg(id);
  if (svg === undefined) throw new Error(`Missing packaged technology icon '${id}'`);
  writeFileSync(path.join(targetAssets, `${id}.svg`), svg);
}

cpSync('../packages/archinsight-graphviz/src/webfonts', 'dist/webfonts', { recursive: true });
mkdirSync('dist/licenses', { recursive: true });
copyFileSync('../packages/archinsight-icons/src/generated/DEVICON-LICENSE', 'dist/licenses/DEVICON-LICENSE');
for (const license of ['Carlito-OFL.txt', 'NotoColorEmoji-OFL.txt']) {
  copyFileSync('../packages/archinsight-graphviz/src/fonts/' + license, 'dist/licenses/' + license);
}
const iconAudit = JSON.parse(readFileSync('../packages/archinsight-icons/src/generated/audit.json', 'utf8'));
writeFileSync('dist/licenses/technology-icons-source.json', `${JSON.stringify({
  ...iconAudit.source,
  license: 'MIT',
  notice: 'Product names, logos, and brands remain subject to their respective owners.',
}, null, 2)}\n`);
