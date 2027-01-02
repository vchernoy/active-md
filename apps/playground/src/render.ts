// The Playground's use of the published render Worker: its limits, its options and its wording.
import { createRenderClient, type RenderClient, type RenderFailure, type RenderOutcome } from '@vchernoy/active-runtime/render';
import { MAX_DOCUMENT_BYTES } from './share';

/** The page ships KaTeX's CSS and fonts (bundled, no network), so use its HTML output; MathML stays for screen readers. */
export const MATH_OUTPUT = 'htmlAndMathml' as const;

/** Renders a text with the page's language. `colorCode`: mark the Python code that may be colored. */
export type Render = (text: string, colorCode?: boolean) => Promise<RenderOutcome>;

/** The existing share-link byte limit also bounds local editor requests. */
export const createPlaygroundRenderer = (): RenderClient => createRenderClient({
  maxSourceBytes: MAX_DOCUMENT_BYTES,
  createWorker: () => new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' }),
});

export const renderOptions = (locale: string, colorCode: boolean) => ({
  locale, output: MATH_OUTPUT, quizManifest: true, highlightCode: colorCode ? 'viewport' as const : false,
});

export const renderFailureText = (kind: RenderFailure): string => ({
  'source-size': 'Document is too large to render (the limit is 1,000,000 UTF-8 bytes).',
  'result-size': 'Rendered document or diagnostics are too large. Try a smaller document.',
  timeout: 'Rendering timed out. This document may be too complex. Try simplifying it.',
  unavailable: 'The rendering worker could not start or stopped unexpectedly. Try again.',
  'render-error': 'The document could not be rendered. Try simplifying it.',
})[kind];
