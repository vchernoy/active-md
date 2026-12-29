// Messages and bounds shared by the render client and its Worker. No renderer import: the client
// uses this file, and must never pull the parser into the page.
import type { QuizManifest, RenderMessage, RenderOptions } from '@vchernoy/remark-active';

/** Host limits, separate from the Markdown/Calc language and the synchronous renderer. */
export const RENDER_WORKER_LIMITS = Object.freeze({
  /** UTF-8 bytes of Markdown accepted for one render. */
  maxSourceBytes: 256 * 1024,
  /** UTF-8 bytes of the serialized HTML, messages and quiz manifest together. */
  maxResultBytes: 8 * 1024 * 1024,
  maxMessages: 2000,
  /** Loading the Worker and its imports. */
  startupMs: 10_000,
  /** One render, counted from the moment the source is sent to a ready Worker. */
  deadlineMs: 3500,
});
export type RenderWorkerLimits = { -readonly [K in keyof typeof RENDER_WORKER_LIMITS]: number };

export type RenderPayload = { html: string; messages: RenderMessage[]; quiz?: QuizManifest };
export type RenderFailure = 'source-size' | 'result-size' | 'timeout' | 'unavailable' | 'render-error';
export type RenderJobOutcome = { kind: 'ok'; payload: RenderPayload } | { kind: 'source-size' | 'result-size' | 'render-error' };
export type RenderOutcome = { kind: 'ok'; payload: RenderPayload } | { kind: RenderFailure } | { kind: 'cancelled' };

export type RenderRequest = {
  id: number;
  markdown: string;
  options: RenderOptions;
  bounds: Pick<RenderWorkerLimits, 'maxSourceBytes' | 'maxResultBytes' | 'maxMessages'>;
  /** When true, omit HTML from the reply payload so hosts needing only diagnostics skip HTML in reply JSON and cross-thread cloning; rendering still constructs it. */
  diagnosticsOnly?: true;
};
export type RenderReply = { kind: 'ready' } | ({ id: number } & RenderJobOutcome);

// Reject huge UTF-16 strings without allocating an encoded copy; count UTF-8 only below that bound.
export function sourceFits(text: string, maxBytes: number): boolean {
  return text.length <= maxBytes && new TextEncoder().encode(text).length <= maxBytes;
}

export function resultFits(payload: RenderPayload, maxBytes: number, maxMessages: number): boolean {
  if (payload.html.length > maxBytes || payload.messages.length > maxMessages) return false;
  let chars = payload.html.length;
  for (const message of payload.messages) {
    chars += message.message.length;
    if (chars > maxBytes) return false;
  }
  const json = JSON.stringify(payload);
  return json.length <= maxBytes && new TextEncoder().encode(json).length <= maxBytes;
}
