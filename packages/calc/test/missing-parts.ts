import { Kept } from '../src/missing-kept.js';
import { Problems } from '../src/missing-problems.js';
import { Names, type Place } from '../src/missing-scope.js';
import { ranOut, Steps } from '../src/missing-steps.js';
import { Values, type Missing } from '../src/missing-values.js';

/** What the tests of the analysis of missing numbers share: its parts without the rules, and values and work as text and numbers. */
export function parts(limit = 1000) {
  const steps = new Steps(limit), kept = new Kept();
  return { steps, kept, values: new Values(kept, steps), names: new Names(steps) };
}

/** Document scope, with a list of problems of its own. */
export const documentScope = (): Place => ({ problems: new Problems() });
export const messages = (at: Place): string[] => at.problems.diagnostics().map(d => `${d.span.start}: ${d.message}`);

/** A value as text: `-` present, `?` missing, `[?]` in an array, `{ a: ? }` in a record. */
export function brief(v: Missing): string {
  if (v.k === 'arr') return `[${brief(v.of)}]`;
  if (v.k === 'rec') return `{ ${[...v.fields].map(([name, f]) => `${name}: ${brief(f)}`).join(', ')} }`;
  return v.k === 'present' ? '-' : v.k === 'missing' ? '?' : 'unsure';
}

/** How many steps are left, by taking them. */
export function left(steps: Steps): number {
  for (let n = 0; ; n++) {
    try { steps.take(); } catch (e) { if (ranOut(e)) return n; throw e; }
  }
}
