// The Playground's use of the published render Worker: its limits, its options and its wording.
import { createRenderClient, type RenderClient, type RenderFailure } from '@vchernoy/active-runtime/render';
import { MAX_DOCUMENT_BYTES } from './share';

/** The existing share-link byte limit also bounds local editor requests. */
export const createPlaygroundRenderer = (): RenderClient => createRenderClient({
  maxSourceBytes: MAX_DOCUMENT_BYTES,
  createWorker: () => new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' }),
});

export const renderOptions = (locale: string, colorCode: boolean) => ({
  locale, output: 'htmlAndMathml' as const, quizManifest: true, highlightCode: colorCode ? 'viewport' as const : false,
});

export const renderFailureText = (kind: RenderFailure): string => ({
  'source-size': 'Document is too large to render (the limit is 1,000,000 UTF-8 bytes).',
  'result-size': 'Rendered document or diagnostics are too large. Try a smaller document.',
  timeout: 'Rendering timed out. This document may be too complex. Try simplifying it.',
  unavailable: 'The rendering worker could not start or stopped unexpectedly. Try again.',
  'render-error': 'The document could not be rendered. Try simplifying it.',
})[kind];
