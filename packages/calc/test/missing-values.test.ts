import { describe, expect, it } from 'vitest';
import { elementOf, fieldOf, MISSING, PRESENT, UNSURE, type Missing } from '../src/missing-values.js';
import { brief, left, parts } from './missing-parts.js';

const { values, kept } = parts(100_000);
const rec = (fields: Record<string, Missing>) => values.recordOf(new Map(Object.entries(fields)));
const arr = values.arrayOf.bind(values), join = values.join.bind(values);

describe('values', () => {
  it('are the same object when they are equal', () => {
    expect(arr(MISSING)).toBe(arr(MISSING));
    expect(rec({ a: MISSING, b: arr(MISSING) })).toBe(rec({ b: arr(MISSING), c: PRESENT, a: MISSING }));
    expect(rec({ a: MISSING })).not.toBe(rec({ b: MISSING }));
    expect(arr(arr(MISSING))).not.toBe(arr(MISSING));
  });

  it('are present when everything in them is', () => {
    expect([arr(PRESENT), rec({}), rec({ a: PRESENT, b: PRESENT })]).toEqual([PRESENT, PRESENT, PRESENT]);
  });

  it('are read by element and field; what an unsure one holds is unsure', () => {
    const v = rec({ a: MISSING, b: PRESENT });
    expect([elementOf(arr(v)), elementOf(PRESENT), elementOf(UNSURE)]).toEqual([v, PRESENT, UNSURE]);
    expect([fieldOf(v, 'a'), fieldOf(v, 'b'), fieldOf(v, 'other'), fieldOf(PRESENT, 'a'), fieldOf(UNSURE, 'a')]).toEqual([MISSING, PRESENT, PRESENT, PRESENT, UNSURE]);
  });
});

describe('either of two values', () => {
  it('can be missing wherever one can', () => {
    expect([join(PRESENT, MISSING), join(MISSING, PRESENT), join(MISSING, MISSING), join(PRESENT, PRESENT)]).toEqual([MISSING, MISSING, MISSING, PRESENT]);
    expect(join(arr(rec({ a: MISSING })), arr(rec({ b: MISSING })))).toBe(arr(rec({ a: MISSING, b: MISSING })));
    expect(join(rec({ a: rec({ b: MISSING }) }), rec({ a: rec({ c: arr(MISSING) }) }))).toBe(rec({ a: rec({ b: MISSING, c: arr(MISSING) }) }));
  });

  it('is unsure when one is', () => {
    expect([join(UNSURE, arr(MISSING)), join(MISSING, UNSURE), join(PRESENT, UNSURE)]).toEqual([UNSURE, UNSURE, UNSURE]);
  });

  it('keeps the first of two that are not alike, which is an error of types', () => {
    expect(join(arr(MISSING), rec({ a: MISSING }))).toEqual(arr(MISSING));
  });
});

describe('a value without one missing number', () => {
  it('keeps the others', () => {
    const v = rec({ a: rec({ b: MISSING, c: MISSING }), d: MISSING });
    expect(brief(values.without(v, ['a', 'b']))).toBe('{ a: { c: ? }, d: ? }');
    expect(values.without(rec({ a: rec({ b: MISSING }) }), ['a', 'b'])).toBe(PRESENT);
    expect([values.without(MISSING, []), values.without(UNSURE, [])]).toEqual([PRESENT, PRESENT]);
  });

  it('is the value itself when that number is not one that can be missing', () => {
    const v = rec({ a: arr(MISSING) });
    expect([values.without(v, ['b']), values.without(v, ['a']), values.without(v, ['a', 'b']), values.without(v, [])]).toEqual([v, v, v, v]);
    expect([values.without(UNSURE, ['a']), values.without(arr(MISSING), [])]).toEqual([UNSURE, arr(MISSING)]);
  });
});

describe('the work', () => {
  /** The steps that `run` takes. */
  const steps = (run: (p: ReturnType<typeof parts>) => void): number => { const p = parts(100); run(p); return 100 - left(p.steps); };

  it('is a step for a record and one for each field, present ones too', () => {
    expect(steps(p => p.values.recordOf(new Map([['a', MISSING], ['b', PRESENT]])))).toBe(3);
    expect(steps(p => p.values.arrayOf(MISSING))).toBe(0);
  });

  it('is done once for the same two values, in either order', () => {
    const first = (p: ReturnType<typeof parts>) => p.values.recordOf(new Map([['a', MISSING]])), second = (p: ReturnType<typeof parts>) => p.values.recordOf(new Map([['b', MISSING]]));
    const made = steps(p => { first(p); second(p); });
    // One step, and the record of both fields.
    expect(steps(p => p.values.join(first(p), second(p))) - made).toBe(1 + 3);
    expect(steps(p => { const a = first(p), b = second(p); p.values.join(a, b); p.values.join(b, a); }) - made).toBe(1 + 3);
    expect(steps(p => p.values.join(PRESENT, MISSING))).toBe(0);
  });
});

it('a value of an expression that is gone is never taken for another', () => {
  const gone = kept.apart(() => rec({ gone: MISSING })), next = kept.apart(() => rec({ next: MISSING }));
  expect(next.id).not.toBe(gone.id);
  expect(brief(join(gone, next))).toBe('{ gone: ?, next: ? }');
});
