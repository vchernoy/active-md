import type { QuizGroup } from '@vchernoy/remark-active';
import { seedFits, type SeedBounds } from './quiz-seed.js';
import type { Snapshot } from './quiz-snapshot.js';
import { MAX_RESPONSE_TEXT } from './quiz-state.js';

/** What the reader had typed or chosen for a question. */
export type SavedResponse = { text: string } | { choices: string[] };

export type SavedAttempt = { status: 'idle' } | {
  status: 'started' | 'checked';
  /** In declaration order, as captured. */
  snapshot: Snapshot;
  responses: ReadonlyMap<string, SavedResponse>;
};

/** The group a saved attempt has to fit. */
export type SavedAttemptTarget = {
  group: QuizGroup;
  fingerprint: string;
  /** The inputs the group reads, in declaration order. */
  inputs: readonly string[];
  bounds: SeedBounds | undefined;
};

export const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** The snapshot: exactly the inputs the group reads, each once, with finite values and a seed in range. */
function readSnapshot(raw: unknown, { group, inputs, bounds }: SavedAttemptTarget): Snapshot | undefined {
  if (!Array.isArray(raw) || raw.length !== inputs.length) return undefined;
  const values = new Map<string, number>();
  for (const pair of raw.slice()) {
    if (!Array.isArray(pair) || pair.length !== 2) return undefined;
    const [name, value] = pair as unknown[];
    if (typeof name !== 'string' || !inputs.includes(name) || values.has(name) || typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    if (name === group.seed && (!bounds || !seedFits(bounds, value))) return undefined;
    values.set(name, value);
  }
  return new Map(inputs.map(name => [name, values.get(name)!] as const));
}

/** Known questions of the right type, each at most once; choices that exist, one for a single choice. */
function readResponses(raw: unknown, { group }: SavedAttemptTarget): Map<string, SavedResponse> | undefined {
  if (!Array.isArray(raw) || raw.length > group.questions.length) return undefined;
  const given = new Map<string, SavedResponse>();
  for (const response of raw.slice()) {
    if (!isRecord(response)) return undefined;
    const question = group.questions.find(candidate => candidate.id === response.questionId);
    if (!question || given.has(question.id) || response.type !== question.type) return undefined;
    if (question.type === 'number') {
      if (typeof response.text !== 'string' || response.text.length > MAX_RESPONSE_TEXT) return undefined;
      given.set(question.id, { text: response.text });
    } else {
      const chosen = response.choices;
      if (!Array.isArray(chosen) || chosen.length > question.choices.length) return undefined;
      const ids = chosen.slice();
      if (!ids.every(id => typeof id === 'string' && question.choices.some(choice => choice.id === id)) || new Set(ids).size !== ids.length) return undefined;
      if (question.type === 'single' && ids.length > 1) return undefined;
      given.set(question.id, { choices: ids as string[] });
    }
  }
  return given;
}

/** Read a host's saved entry for a group (#301). It is untrusted: anything that doesn't fit the group gives undefined. */
export function readSavedAttempt(entry: Record<string, unknown>, target: SavedAttemptTarget): SavedAttempt | undefined {
  if (entry.fingerprint !== target.fingerprint) return undefined;
  const status = entry.status;
  if (status === 'idle') return { status };
  if (status !== 'started' && status !== 'checked') return undefined;
  const snapshot = readSnapshot(entry.inputs, target);
  const responses = snapshot && readResponses(entry.responses, target);
  return responses && { status, snapshot, responses };
}
