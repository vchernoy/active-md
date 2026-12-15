/// <reference types="vite/client" />

declare module '*.md?raw' { const source: string; export default source; }
interface ImportMeta {
  /** Vite's build-time glob import, as used for the bundled examples. */
  glob(pattern: string, options: { query: '?raw'; import: 'default'; eager: true }): Record<string, string>;
}
