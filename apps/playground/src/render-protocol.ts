// Host limits, separate from the Markdown/Calc language and synchronous renderer API.
import type { QuizManifest, RenderMessage } from '@vchernoy/remark-active';
import { MAX_DOCUMENT_BYTES } from './share';

/** The existing share-link byte limit also bounds local editor requests. */
export const MAX_RENDER_SOURCE_BYTES = MAX_DOCUMENT_BYTES;
/** Bound *all* serialized response fields before crossing the Worker boundary. */
export const MAX_RENDER_RESULT_BYTES = 8 * 1024 * 1024;
export const MAX_RENDER_MESSAGES = 2000;
export const RENDER_DEADLINE_MS = 3500;
export const WORKER_STARTUP_MS = 10000;

export type RenderRequest = { id: number; text: string; locale: string; colorCode: boolean };
export type RenderPayload = { html: string; messages: RenderMessage[]; quiz?: QuizManifest };
export type RenderFailure = 'source-size' | 'result-size' | 'timeout' | 'unavailable' | 'render-error';
export type RenderJobOutcome = { kind: 'ok'; payload: RenderPayload } | { kind: RenderFailure };
export type RenderOutcome = RenderJobOutcome | { kind: 'cancelled' };
export type RenderReply = { kind: 'ready' } | ({ id: number } & RenderJobOutcome);

// Reject huge UTF-16 strings without allocating an encoded copy; count UTF-8 only below that bound.
export function sourceFits(text: string): boolean {
  return text.length <= MAX_RENDER_SOURCE_BYTES && new TextEncoder().encode(text).length <= MAX_RENDER_SOURCE_BYTES;
}

export function resultFits(payload: RenderPayload): boolean {
  if (payload.html.length > MAX_RENDER_RESULT_BYTES || payload.messages.length > MAX_RENDER_MESSAGES) return false;
  let chars = payload.html.length;
  for (const message of payload.messages) {
    chars += message.message.length;
    if (chars > MAX_RENDER_RESULT_BYTES) return false;
  }
  const json = JSON.stringify(payload);
  return json.length <= MAX_RENDER_RESULT_BYTES && new TextEncoder().encode(json).length <= MAX_RENDER_RESULT_BYTES;
}

export const renderFailureText = (kind: RenderFailure): string => ({
  'source-size': 'Document is too large to render (the limit is 1,000,000 UTF-8 bytes).',
  'result-size': 'Rendered document or diagnostics are too large. Try a smaller document.',
  timeout: 'Rendering timed out. This document may be too complex. Try simplifying it.',
  unavailable: 'The rendering worker could not start or stopped unexpectedly. Try again.',
  'render-error': 'The document could not be rendered. Try simplifying it.',
})[kind];
