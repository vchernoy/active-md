import type { Kept, Results } from './missing-kept.js';
import type { Steps } from './missing-steps.js';

/**
 * What of a value can be missing. `PRESENT`: nothing. `MISSING`: the value itself, a number.
 * `arr`: something in its elements; `rec`: something in the listed fields, the others are present.
 * `UNSURE`: the analysis gave up. Values are interned, so equal ones are the same object.
 */
export type Missing =
  | { readonly k: 'present' | 'missing' | 'unsure'; readonly id: number }
  | { readonly k: 'arr'; readonly id: number; readonly depth: number; readonly of: Missing }
  | { readonly k: 'rec'; readonly id: number; readonly depth: number; readonly fields: ReadonlyMap<string, Missing> };
export const PRESENT: Missing = { k: 'present', id: 0 };
export const MISSING: Missing = { k: 'missing', id: 1 };
export const UNSURE: Missing = { k: 'unsure', id: 2 };

/** The kinds of values that `join` compares. Of two that differ, the later one wins. */
const KINDS: readonly Missing['k'][] = ['rec', 'arr', 'missing'];

/** How many arrays and records lie around the deepest number that can be missing. */
export const depthOf = (v: Missing): number => (v.k === 'arr' || v.k === 'rec' ? v.depth : 0);

/** The operators whose result is missing when an operand is. */
export const ARITHMETIC: ReadonlySet<string> = new Set(['+', '-', '*', '/', '%', '^']);

/** What an element of an array can be, and a field of a record. */
export const elementOf = (v: Missing): Missing => (v.k === 'arr' ? v.of : v === UNSURE ? UNSURE : PRESENT);
export const fieldOf = (v: Missing, name: string): Missing => (v.k === 'rec' ? v.fields.get(name) ?? PRESENT : v === UNSURE ? UNSURE : PRESENT);

/** Makes values of others. The work is counted in `steps`. */
export class Values {
  private readonly interned: Results<string, Missing>;
  private readonly joins: Results<string, Missing>;
  private readonly cuts: Results<string, Missing>;
  /** Ids stay unique, so a value from an ended layer never matches another. */
  private nextId = 3;

  constructor(private readonly kept: Kept, private readonly steps: Steps) {
    this.interned = kept.table();
    this.joins = kept.table();
    this.cuts = kept.table();
  }

  /** An array with elements that can be `of`. */
  arrayOf(of: Missing): Missing {
    return of === PRESENT ? PRESENT : this.intern(`[${of.id}`, id => ({ k: 'arr', id, depth: 1 + depthOf(of), of }));
  }
  recordOf(fields: ReadonlyMap<string, Missing>): Missing {
    this.steps.take(1 + fields.size);
    const kept = [...fields].filter(([, v]) => v !== PRESENT);
    if (!kept.length) return PRESENT;
    const key = kept.map(([name, v]) => `${this.kept.numberOf(name)}:${v.id}`).sort().join();
    return this.intern(`{${key}`, id => ({ k: 'rec', id, depth: 1 + Math.max(...kept.map(([, f]) => depthOf(f))), fields: new Map(kept) }));
  }
  /** Either value: whatever can be missing in one can be missing. */
  join(a: Missing, b: Missing): Missing {
    if (a === b || b === PRESENT) return a;
    if (a === PRESENT) return b;
    if (a === UNSURE || b === UNSURE) return UNSURE;
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    const done = this.joins.get(key);
    if (done) return done;
    this.steps.take();
    // Values of different kinds are a type error, reported elsewhere if their types are known. The same kind wins in either order, so a loop that
    // joins more and more values never comes back to an earlier one.
    let v = KINDS.indexOf(a.k) > KINDS.indexOf(b.k) ? a : b;
    if (a.k === 'arr' && b.k === 'arr') v = this.arrayOf(this.join(a.of, b.of));
    else if (a.k === 'rec' && b.k === 'rec') {
      const fields = new Map(a.fields);
      for (const [name, f] of b.fields) fields.set(name, this.join(fields.get(name) ?? PRESENT, f));
      v = this.recordOf(fields);
    }
    this.joins.set(key, v);
    return v;
  }
  /** `v` where nothing deeper than `depth` arrays and records can be missing. */
  upTo(v: Missing, depth: number): Missing {
    if (depthOf(v) <= depth || (v.k !== 'arr' && v.k !== 'rec')) return v;
    if (!depth) return PRESENT;
    const key = `${v.id}<${depth}`;
    const done = this.cuts.get(key);
    if (done) return done;
    this.steps.take();
    const cut = v.k === 'arr' ? this.arrayOf(this.upTo(v.of, depth - 1))
      : this.recordOf(new Map([...v.fields].map(([name, f]) => [name, this.upTo(f, depth - 1)])));
    this.cuts.set(key, cut);
    return cut;
  }
  /** `v` where the number at `path`, a list of fields, is present. */
  without(v: Missing, path: readonly string[]): Missing {
    const [name, ...rest] = path;
    if (name === undefined) return v === MISSING || v === UNSURE ? PRESENT : v;
    if (v.k !== 'rec' || !v.fields.has(name)) return v;
    return this.recordOf(new Map(v.fields).set(name, this.without(v.fields.get(name)!, rest)));
  }

  private intern(key: string, make: (id: number) => Missing): Missing {
    let v = this.interned.get(key);
    if (!v) this.interned.set(key, v = make(this.nextId++));
    return v;
  }
}
