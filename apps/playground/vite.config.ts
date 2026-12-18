import { fullReference } from './llms-full';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const src = (p: string) => fileURLToPath(new URL(`../../packages/${p}`, import.meta.url));

export default defineConfig({
  // GitHub Pages serves the site under /active-md/; set BASE there.
  base: process.env.BASE ?? '/',
  resolve: {
    alias: {
      '@vchernoy/calc': src('calc/src/index.ts'),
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
