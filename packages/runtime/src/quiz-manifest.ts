import { DEFAULT_LIMITS } from '@vchernoy/calc';
import type { QuizManifest } from '@vchernoy/remark-active';
import { fail, ManifestFailure, readList, readRecord, type ManifestProblem } from './quiz-manifest-reader.js';
import { createGroupReader } from './quiz-manifest-schema.js';
import { createManifestTotals } from './quiz-manifest-totals.js';

export type QuizManifestInspection = { kind: 'valid'; manifest: QuizManifest } | { kind: 'invalid'; reason: ManifestProblem };

/** Schema trust boundary only: does not prove compatibility with a source, session or DOM. */
export function inspectQuizManifest(value: unknown): QuizManifestInspection {
  try {
    const root = readRecord(value);
    if (typeof root.version !== 'number' || !Number.isSafeInteger(root.version) || root.version < 1) return fail('malformed');
    if (root.version !== 1) return fail('version');
    const groups = readList(root.groups).map(createGroupReader(createManifestTotals()));
    const manifest: QuizManifest = { version: 1, groups };
    if (JSON.stringify(manifest).length > DEFAULT_LIMITS.maxSourceLength) return fail('too-large');
    return { kind: 'valid', manifest };
  } catch (error) {
    // Anything that a getter or a proxy throws means that the data can't be read.
    return { kind: 'invalid', reason: error instanceof ManifestFailure ? error.reason : 'malformed' };
  }
}
