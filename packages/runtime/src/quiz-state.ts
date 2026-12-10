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
export function quizFingerprint(group: QuizGroup, inputs: readonly string[], calc: readonly string[]): string {
  const withoutPositions = (key: string, value: unknown) =>
    key === 'source' && value !== null && typeof value === 'object' && 'line' in value ? undefined : value;
  return 'v2-' + hash(JSON.stringify([group, [...inputs].sort(), calc], withoutPositions));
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
