import { fullReference } from './llms-full';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultClientConditions, defineConfig } from 'vite';

const src = (p: string) => fileURLToPath(new URL(`../../packages/${p}`, import.meta.url));

export default defineConfig({
  // The Pages workflow supplies the published path through BASE.
  base: process.env.BASE ?? '/',
  resolve: {
    // micromark's decoder provides an explicit worker-safe export. Vite's
    // browser condition otherwise selects a DOM-based decoder (document.createElement
    // at import time). Dev optimizer and production Worker must use the same pure table.
    conditions: ['worker', ...defaultClientConditions],
    alias: {
      '@vchernoy/calc': src('calc/src/index.ts'),
      '@vchernoy/remark-active/highlight': src('remark/src/highlight.ts'),
      '@vchernoy/active-runtime/render/worker': src('runtime/src/render-worker.ts'),
      '@vchernoy/active-runtime/render': src('runtime/src/render.ts'),
      '@vchernoy/active-runtime/highlight/worker': src('runtime/src/highlight-worker.ts'),
      '@vchernoy/active-runtime/highlight.css': src('runtime/highlight.css'),
      '@vchernoy/active-runtime/highlight': src('runtime/src/highlight.ts'),
      '@vchernoy/remark-active/tex': src('remark/src/tex.ts'),
      '@vchernoy/remark-active/selection': src('remark/src/selection.ts'),
      '@vchernoy/remark-active/chart': src('remark/src/chart.ts'),
      '@vchernoy/remark-active/generator': src('remark/src/generator.ts'),
      '@vchernoy/remark-active/flow': src('remark/src/flow.ts'),
      '@vchernoy/remark-active/visuals': src('remark/src/visuals.ts'),
      '@vchernoy/remark-active': src('remark/src/index.ts'),
      '@vchernoy/active-runtime/style.css': src('runtime/style.css'),
      '@vchernoy/active-runtime/sketch.css': src('runtime/sketch.css'),
      '@vchernoy/active-runtime/styles.css': src('runtime/styles.css'),
      '@vchernoy/active-runtime': src('runtime/src/index.ts'),
    },
  },
  plugins: [{
    name: 'playground-llms-full',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'llms-full.txt', source: fullReference() });
      this.emitFile({ type: 'asset', fileName: 'highlight-notices.txt', source: readFileSync(src('runtime/highlight-notices.txt')) });
    },
  }, {
    // Emit the same Playground shell at a directly bookmarkable Pages path.
    name: 'playground-demo-entry',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['index.html'];
      if (page?.type === 'asset') this.emitFile({ type: 'asset', fileName: 'demo/index.html', source: page.source });
    },
  }],
  build: { target: 'es2022' },
});
