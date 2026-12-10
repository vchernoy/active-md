import type { QuizGroup } from '@vchernoy/remark-active';

/** What the reader typed (numeric questions keep raw text, so unfinished entries survive) or chose. */
export type QuizResponseState = Readonly<
  { questionId: string; type: 'number'; text: string } |
  { questionId: string; type: 'single' | 'multiple'; choices: readonly string[] }
>;

/** One quiz group's state (#301). It holds the snapshot and responses, never an answer key. */
export type QuizGroupState = Readonly<{
  group: string;
  /** Identifies the group's questions and the inputs it reads; state from an edited document is dropped. */
  fingerprint: string;
  status: 'idle' | 'started' | 'checked';
  /** The snapshot, seed included, in declaration order; empty while idle. */
  inputs: readonly (readonly [string, number])[];
  /** One entry per question while started or checked; empty while idle. */
  responses: readonly QuizResponseState[];
}>;

/** Every mounted quiz group's state, from `mounted.quizState()` or `onQuizState`; restore with `mount(…, { quizState })`. */
export type QuizState = Readonly<{ version: 1; groups: readonly QuizGroupState[] }>;

export const EMPTY_QUIZ_STATE: QuizState = Object.freeze({ version: 1, groups: Object.freeze([]) });

/** Raw answer text longer than this is not restored (an answer is one number). */
export const MAX_RESPONSE_TEXT = 1000;

/** FNV-1a over UTF-16 code units, with two offsets for 64 bits. Not cryptographic: it detects edits, nothing more. */
function hash(text: string): string {
  let a = 0x811c9dc5, b = 0x050c5d1f;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x01000193) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/**
 * A fingerprint of everything a saved attempt depends on, so state from an edited document is dropped, never
 * misapplied (#301): the whole manifest group (questions, types, points, expected expressions, tolerance, choices with
 * their labels and correct flags, conditions, seed), the inputs it reads, and the document's calc source (definitions
 * the answers use, input ranges). Source positions are left out, so moving the quiz or editing prose elsewhere keeps
 * the state; any calc edit drops it.
 *
 * The hash covers the answer key. That reveals nothing new: restoring needs the manifest (or, in a shared document,
 * its source), which already contains it. It only detects edits; it is not a secret.
 */
export function quizFingerprint(group: QuizGroup, inputs: readonly string[], calc: readonly string[], content: readonly string[] = []): string {
  const withoutPositions = (key: string, value: unknown) =>
    key === 'source' && value !== null && typeof value === 'object' && 'line' in value ? undefined : value;
  return 'v3-' + hash(JSON.stringify([group, [...inputs].sort(), calc, content], withoutPositions));
}

/** Markers of a question's structure and conditions: their content is authored text, so it is read. */
const STRUCTURAL = new Set(['data-active-question', 'data-active-answer', 'data-active-choice', 'data-active-when', 'data-active-when-id', 'data-active-when-constant', 'data-active-when-disabled']);

/**
 * What a question shows, independent of values, locale and choice order (#304): its text, with every live element
 * (a `:value`, math with `{{…}}`, a chart, a control) replaced by its `data-active-*` attributes, which hold the
 * expressions and formats it renders from. Read before the runtime updates or shuffles anything. Part of the
 * fingerprint, so editing a question's prompt or a binding in it drops a saved attempt.
 */
export function questionContent(question: HTMLElement): string {
  const parts: string[] = [];
  const visit = (node: Node, live: boolean): void => {
    if (node.nodeType === 3) {
      if (!live) { const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim(); if (text) parts.push(text); }
      return;
    }
    if (node.nodeType !== 1) return;
    // MathML and SVG elements have no dataset: read the attributes themselves.
    const el = node as Element;
    const attrs = el.getAttributeNames().filter(name => name.startsWith('data-active-')).sort();
    if (attrs.length) parts.push(`<${el.tagName.toLowerCase()} ${attrs.map(name => `${name}=${JSON.stringify(el.getAttribute(name))}`).join(' ')}>`);
    const rendered = live || attrs.some(name => !STRUCTURAL.has(name));
    for (const child of el.childNodes) visit(child, rendered);
  };
  visit(question, false);
  return parts.join('\n');
}

/** Deeply frozen, detached copy. */
export function freezeGroupState(state: QuizGroupState): QuizGroupState {
  return Object.freeze({
    group: state.group, fingerprint: state.fingerprint, status: state.status,
    inputs: Object.freeze(state.inputs.map(([name, value]) => Object.freeze([name, value] as const))),
    responses: Object.freeze(state.responses.map(response => Object.freeze(response.type === 'number'
      ? { questionId: response.questionId, type: response.type, text: response.text }
      : { questionId: response.questionId, type: response.type, choices: Object.freeze([...response.choices]) }))),
  });
}

/** Read the entries of an untrusted state, bounded; anything malformed at the top level gives none. */
export function stateEntries(value: unknown, max: number): unknown[] {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const record = value as Record<string, unknown>;
    if (record.version !== 1) return [];
    const groups = record.groups;
    if (!Array.isArray(groups) || groups.length > max) return [];
    return groups.slice();
  } catch {
    return [];
  }
}
