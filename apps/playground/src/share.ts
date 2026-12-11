/**
 * Documents in share links: deflate-raw, then base64url, in `#doc=…`. Nothing leaves the browser.
 * The sender may add parts, each `&name=` and base64url (which never contains `&`), so links
 * without them read as before:
 * - `&in=`: their reader values (#293), a JSON object `{ name: number }`;
 * - `&quiz=`: their quiz state (#318), the runtime's `QuizState` JSON, deflate-raw compressed.
 * Unknown parts are ignored.
 */
const PREFIX = '#doc=';
const INPUTS = 'in';
const QUIZ = 'quiz';

function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}

/** Shared documents are text; refuse anything that inflates past this (a "zip bomb" link). */
export const MAX_DOCUMENT_BYTES = 1_000_000;

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new Error('the shared document is too large'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

export class DocumentTooLarge extends Error {
  constructor(readonly bytes: number) { super('the document is too large to share'); }
}

/** Reader values a link may carry; more, or a longer part, and the values are ignored. */
export const MAX_SHARED_INPUTS = 1000;
export const MAX_INPUTS_CHARS = 64_000;

/** The values would not fit in a link; nothing is dropped silently, so the link isn't made. */
export class ValuesTooLarge extends Error {
  constructor(readonly count: number) { super('too many reader values to share'); }
}

/** Quiz state a link may carry: encoded characters, and bytes once inflated. */
export const MAX_QUIZ_CHARS = 64_000;
export const MAX_QUIZ_BYTES = 500_000;

/** The quiz state would not fit in a link; the link isn't made. */
export class QuizTooLarge extends Error {
  constructor() { super('the quiz state is too large to share'); }
}

/**
 * `quiz` is the runtime's `QuizState` (from `mounted.quizState()`); the recipient's runtime
 * validates it. Throws DocumentTooLarge for documents that a link couldn't open again (see
 * MAX_DOCUMENT_BYTES), ValuesTooLarge for values it couldn't carry whole (see MAX_SHARED_INPUTS,
 * MAX_INPUTS_CHARS) and QuizTooLarge for quiz state over MAX_QUIZ_CHARS.
 */
export async function encodeDocument(markdown: string, inputs?: ReadonlyMap<string, number>, quiz?: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(markdown);
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) throw new DocumentTooLarge(bytes.byteLength);
  const values = [...inputs ?? []].filter(([, value]) => Number.isFinite(value));
  const valuesPart = values.length ? toBase64Url(new TextEncoder().encode(JSON.stringify(Object.fromEntries(values)))) : '';
  if (values.length > MAX_SHARED_INPUTS || valuesPart.length > MAX_INPUTS_CHARS) throw new ValuesTooLarge(values.length);
  let quizPart = '';
  if (quiz !== undefined) {
    const json = new TextEncoder().encode(JSON.stringify(quiz));
    if (json.byteLength > MAX_QUIZ_BYTES) throw new QuizTooLarge();
    quizPart = toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
    if (quizPart.length > MAX_QUIZ_CHARS) throw new QuizTooLarge();
  }
  const packed = await pipe(bytes, new CompressionStream('deflate-raw'));
  return PREFIX + toBase64Url(packed) + (valuesPart && `&${INPUTS}=${valuesPart}`) + (quizPart && `&${QUIZ}=${quizPart}`);
}

export type SharedDocument = {
  text: string;
  /** The sender's reader values, if the link carries them. */
  inputs?: Map<string, number>;
  /** The link carried values that could not be read; the document opens with authored defaults. */
  damagedInputs?: true;
  /** The sender's quiz state, untrusted: pass it to `mount(…, { quizState })`, which validates it. */
  quiz?: unknown;
  /** The link carried quiz state that could not be read; quizzes start fresh. */
  damagedQuiz?: true;
};

/** Quiz state from a link's `&quiz=` part, or undefined if it is damaged or too large. */
async function decodeQuiz(part: string): Promise<unknown> {
  if (part.length > MAX_QUIZ_CHARS) return undefined;
  try {
    const raw = await pipe(fromBase64Url(part), new DecompressionStream('deflate-raw'), MAX_QUIZ_BYTES);
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined;
  } catch { return undefined; }
}

/** Values from a link's `&in=` part, or undefined if they are damaged or too many. */
function decodeInputs(part: string): Map<string, number> | undefined {
  if (part.length > MAX_INPUTS_CHARS) return undefined;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromBase64Url(part)));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    const entries = Object.entries(parsed);
    if (entries.length > MAX_SHARED_INPUTS) return undefined;
    const values = new Map<string, number>();
    for (const [name, value] of entries) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
      values.set(name, value);
    }
    return values;
  } catch { return undefined; }
}

/** The document (values, quiz state) in a hash, undefined if there is none; throws if the document is damaged. */
export async function decodeShare(hash: string): Promise<SharedDocument | undefined> {
  if (!hash.startsWith(PREFIX)) return undefined;
  const [body = '', ...rest] = hash.slice(PREFIX.length).split('&');
  const raw = await pipe(fromBase64Url(body), new DecompressionStream('deflate-raw'), MAX_DOCUMENT_BYTES);
  const shared: SharedDocument = { text: new TextDecoder('utf-8', { fatal: true }).decode(raw) };
  const part = (name: string) => rest.find(p => p.startsWith(`${name}=`))?.slice(name.length + 1);
  const values = part(INPUTS);
  if (values !== undefined) {
    const inputs = decodeInputs(values);
    if (inputs) shared.inputs = inputs; else shared.damagedInputs = true;
  }
  const quizPart = part(QUIZ);
  if (quizPart !== undefined) {
    const quiz = await decodeQuiz(quizPart);
    if (quiz !== undefined) shared.quiz = quiz; else shared.damagedQuiz = true;
  }
  return shared;
}

/** The document in a hash, undefined if there is none; throws if the link is damaged. */
export async function decodeDocument(hash: string): Promise<string | undefined> {
  return (await decodeShare(hash))?.text;
}

/**
 * Encode `text` for a share link, unless the document changed while compressing (the reader typed,
 * or loaded the example): then the result would describe an older text, so return undefined.
 * `revision()` is a counter the page bumps on every change.
 */
export async function shareLink(text: string, revision: () => number, encode: (t: string) => Promise<string> = encodeDocument): Promise<string | undefined> {
  const before = revision();
  const hash = await encode(text);
  return revision() === before ? hash : undefined;
}
