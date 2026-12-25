import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  base: './',
  // Optional reproduction against this checkout, after building Calc and remark packages.
  ...(process.env.ACTIVE_MD_WORKSPACE==='1' ? { resolve:{ alias:{ '@vchernoy/remark-active':fileURLToPath(new URL('../../../packages/remark/dist/index.js',import.meta.url)) } } } : {}),
  build: { target: 'es2022', manifest: true, rollupOptions: { input: {
    index: fileURLToPath(new URL('./index.html', import.meta.url)),
    plain: fileURLToPath(new URL('./plain.html', import.meta.url)),
  }}},
});
