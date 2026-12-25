import { sveltekit } from '@sveltejs/kit/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const webSources = fileURLToPath(new URL('./src', import.meta.url));
const workbenchSources = fileURLToPath(
  new URL('../packages/archinsight-workbench/src', import.meta.url)
);
const sharedSourcePackages = [
  '@insight/language',
  '@archinsight/contracts',
  '@archinsight/editor-support',
  '@archinsight/graphviz',
  '@archinsight/icons',
  '@archinsight/workbench'
];
const sharedRuntimeDependencies = [
  'svelte',
  'monaco-editor',
  ...sharedSourcePackages
];

export default defineConfig({
  plugins: [sveltekit()],
  worker: {
    format: 'es'
  },
  ssr: {
    // Workspace packages export their TypeScript/Svelte sources. Node 24 can
    // load the entry .ts file itself, but it cannot resolve the emitted-style
    // sibling .js specifiers back to those sources. Keep the whole graph in
    // Vite so every workspace module is resolved and transformed consistently.
    noExternal: sharedSourcePackages
  },
  resolve: {
    conditions: ['browser'],
    // Resolve the linked workbench to its physical sources and keep browser singletons canonical.
    // Separate symlink and physical module ids can register Monaco extensions more than once.
    preserveSymlinks: false,
    dedupe: sharedRuntimeDependencies,
    alias: [
      {
        find: '@viz-js/viz',
        replacement: fileURLToPath(new URL('./node_modules/@viz-js/viz/dist/viz.js', import.meta.url))
      },
      {
        find: '@insight/language/diagram-viewer-runtime',
        replacement: fileURLToPath(new URL('../packages/insight-language/src/diagram-viewer-runtime.ts', import.meta.url))
      },
      {
        find: '@insight/language/query-editor-runtime',
        replacement: fileURLToPath(new URL('../packages/insight-language/src/query-editor-runtime.ts', import.meta.url))
      },
      {
        find: '@insight/language/diagram-runtime',
        replacement: fileURLToPath(new URL('../packages/insight-language/src/diagram-runtime.ts', import.meta.url))
      },
      {
        find: '@insight/language/indexed-graph-runtime',
        replacement: fileURLToPath(new URL('../packages/insight-language/src/indexed-graph-runtime.ts', import.meta.url))
      },
      {
        find: '@insight/language/flow-render-identity',
        replacement: fileURLToPath(new URL('../packages/insight-language/src/flow-render-identity.ts', import.meta.url))
      },
      {
        find: '@insight/language/node-parallel-parser',
        replacement: fileURLToPath(new URL('../packages/insight-language/src/node-parallel-parser.ts', import.meta.url))
      },
      {
        find: '@insight/language',
        replacement: fileURLToPath(new URL('../packages/insight-language/src/index.ts', import.meta.url))
      },
      {
        find: '@archinsight/icons',
        replacement: fileURLToPath(new URL('../packages/archinsight-icons/src/index.js', import.meta.url))
      }
    ]
  },
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      reportsDirectory: 'coverage',
      allowExternal: true,
      include: [`${webSources}/**/*.{ts,svelte}`, `${workbenchSources}/**/*.{ts,svelte}`],
      exclude: [
        `${webSources}/**/*.test.ts`,
        `${webSources}/**/*.test-support.ts`,
        `${webSources}/**/*.d.ts`,
        `${webSources}/lib/generated/**`,
        `${workbenchSources}/themes/**`,
        // Declarative DI wiring is smoke-tested; its one closure per port is not a unit-coverage scope.
        `${webSources}/lib/workspace/shell/workspace-runtime.ts`
      ]
    }
  },
  optimizeDeps: {
    exclude: ['@insight/language']
  },
  server: {
    fs: { allow: [fileURLToPath(new URL('../packages/archinsight-graphviz/src/webfonts', import.meta.url))] },
    port: 5173
  }
});
