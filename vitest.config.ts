import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'] },
  resolve: {
    // Test packages against each other's sources, not stale builds.
    alias: {
      '@vchernoy/active-runtime/style.css': fileURLToPath(new URL('./packages/runtime/style.css', import.meta.url)),
      '@vchernoy/active-runtime/styles.css': fileURLToPath(new URL('./packages/runtime/styles.css', import.meta.url)),
      '@vchernoy/active-runtime/sketch.css': fileURLToPath(new URL('./packages/runtime/sketch.css', import.meta.url)),
      '@vchernoy/active-runtime/render/worker': fileURLToPath(new URL('./packages/runtime/src/render-worker.ts', import.meta.url)),
      '@vchernoy/active-runtime/render': fileURLToPath(new URL('./packages/runtime/src/render.ts', import.meta.url)),
      '@vchernoy/active-runtime/highlight/worker': fileURLToPath(new URL('./packages/runtime/src/highlight-worker.ts', import.meta.url)),
      '@vchernoy/active-runtime/highlight': fileURLToPath(new URL('./packages/runtime/src/highlight.ts', import.meta.url)),
      '@vchernoy/active-runtime': fileURLToPath(new URL('./packages/runtime/src/index.ts', import.meta.url)),
      '@vchernoy/calc': fileURLToPath(new URL('./packages/calc/src/index.ts', import.meta.url)),
      '@vchernoy/remark-active/highlight': fileURLToPath(new URL('./packages/remark/src/highlight.ts', import.meta.url)),
      '@vchernoy/remark-active/tex': fileURLToPath(new URL('./packages/remark/src/tex.ts', import.meta.url)),
      '@vchernoy/remark-active/selection': fileURLToPath(new URL('./packages/remark/src/selection.ts', import.meta.url)),
      '@vchernoy/remark-active/chart': fileURLToPath(new URL('./packages/remark/src/chart.ts', import.meta.url)),
      '@vchernoy/remark-active/generator': fileURLToPath(new URL('./packages/remark/src/generator.ts', import.meta.url)),
      '@vchernoy/remark-active/flow': fileURLToPath(new URL('./packages/remark/src/flow.ts', import.meta.url)),
      '@vchernoy/remark-active/visuals': fileURLToPath(new URL('./packages/remark/src/visuals.ts', import.meta.url)),
      '@vchernoy/remark-active': fileURLToPath(new URL('./packages/remark/src/index.ts', import.meta.url)),
    },
  },
});
