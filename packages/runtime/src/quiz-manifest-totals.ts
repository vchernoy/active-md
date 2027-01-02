import { DEFAULT_LIMITS } from '@vchernoy/calc';
import { fail, readList, type UntrustedList } from './quiz-manifest-reader.js';

/** Reads the parts of one manifest that share a limit. */
export type ManifestTotals = {
  /** A text, which may be blank. */
  text(raw: unknown): string;
  /** A text that says something. */
  filledText(raw: unknown): string;
  /** The questions of one group: at least one. Their number is charged before any of them is read. */
  questions(raw: unknown): UntrustedList;
  /** The choices of one question: at least one. Their number is charged before any of them is read. */
  choices(raw: unknown): UntrustedList;
};

/** The limits of a whole manifest: how much text, how many questions and how many choices it has in all its groups. */
export function createManifestTotals(): ManifestTotals {
  let chars = 0;
  const text = (raw: unknown): string => {
    if (typeof raw !== 'string') return fail('malformed');
    chars += raw.length;
    // Before anything looks at the text itself.
    if (chars > DEFAULT_LIMITS.maxSourceLength) return fail('too-large');
    return raw;
  };
  const filledText = (raw: unknown): string => {
    const value = text(raw);
    return value.trim() ? value : fail('malformed');
  };
  return { text, filledText, questions: countedLists(), choices: countedLists() };
}

/** Reads nonempty lists that have a limited number of entries together. */
function countedLists(): (raw: unknown) => UntrustedList {
  let count = 0;
  return raw => {
    const entries = readList(raw);
    if (!entries.length) return fail('malformed');
    count += entries.length;
    if (count > DEFAULT_LIMITS.maxDefinitions) return fail('too-large');
    return entries;
  };
}

/** Reads names that must differ from each other. */
export function distinctNames({ filledText }: Pick<ManifestTotals, 'filledText'>): (raw: unknown) => string {
  const seen = new Set<string>();
  return raw => {
    const name = filledText(raw);
    if (seen.has(name)) return fail('malformed');
    seen.add(name);
    return name;
  };
}
