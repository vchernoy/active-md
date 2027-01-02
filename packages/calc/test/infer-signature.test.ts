import { describe, expect, it } from 'vitest';
import { callConstraints, checkCall, createSignature, instantiate, showSignature } from '../src/infer-signature.js';
import { ARR, MAX_TYPE_PARTS, NUM, STR, TooLarge, TypeStore, type Term } from '../src/infer-types.js';
import { unify } from '../src/infer-unify.js';

/** `fn f(r, x, m) { … }`: reads `r.a` as a number, gives `x` back in a record, and takes `max(m)`. */
function example() {
  const store = new TypeStore();
  store.fresh();
  const r = store.fresh(), x = store.fresh(), m = store.fresh(), local = store.fresh();
  store.needsOf(r).set('a', NUM);
  return createSignature(store, [r, x, m], { k: 'rec', fields: new Map<string, Term>([['same', x], ['n', NUM]]) }, new Set([local.id, m.id]));
}

describe('createSignature', () => {
  it('numbers the variables in order of appearance', () => {
    const sig = example();
    expect(showSignature(sig)).toBe('(T1 with { a: number }, T2, T3) -> { same: T2, n: number }');
    expect(sig.params.map(p => p.k === 'var' && p.id)).toEqual([0, 1, 2]);
  });

  it('keeps only the numbers that a call can see', () => {
    expect(example().numbers).toEqual([2]);
    expect(createSignature(new TypeStore(), [NUM], NUM, [7])).not.toHaveProperty('numbers');
  });

  it('gives up on a signature of too many parts', () => {
    const fields = new Map<string, Term>(Array.from({ length: MAX_TYPE_PARTS + 2 }, (_, i) => [`f${i}`, { k: 'rec', fields: new Map() }]));
    expect(() => createSignature(new TypeStore(), [{ k: 'rec', fields }], NUM, [])).toThrow(TooLarge);
  });
});

describe('instantiate', () => {
  it('copies the variables for each call, so one call never fixes another', () => {
    const store = new TypeStore(), sig = example();
    const one = instantiate(store, sig), two = instantiate(store, sig);
    expect(unify(store, one.params[1]!, STR)).toBeUndefined();
    expect(unify(store, two.params[1]!, NUM)).toBeUndefined();
    const same = (copy: typeof one) => store.prune((copy.result as Extract<Term, { k: 'rec' }>).fields.get('same')!);
    expect([same(one), same(two)]).toEqual([STR, NUM]);
  });
});

describe('a type that an error leaves open (#949)', () => {
  it('is marked in the signature, and in each copy of it', () => {
    const store = new TypeStore(), x = store.fresh(), unknown = store.unknown();
    store.needsOf(unknown).set('a', x);
    const sig = createSignature(store, [x], unknown, []);
    expect(sig).toMatchObject({ params: [{ k: 'var', id: 0 }], result: { k: 'var', id: 1, byError: true } });
    expect(sig.params[0]).not.toHaveProperty('byError');
    const call = new TypeStore(), copy = instantiate(call, sig);
    expect([copy.params[0]!, copy.result].map(t => call.isOpenFor('error', t))).toEqual([false, true]);
    // What the body needs of it is still checked at the call.
    expect(unify(call, copy.result, NUM)).toBe('is a number, but a record with "a" is needed');
  });
});

describe('callConstraints', () => {
  it('reports min or max of a value that is no number, at the argument that has it', () => {
    const problems = (argument: Term) => {
      const store = new TypeStore(), sig = example(), copy = instantiate(store, sig);
      expect(unify(store, copy.params[2]!, argument)).toBeUndefined();
      return callConstraints(store, 'f', sig, copy);
    };
    expect(problems(NUM)).toEqual([]);
    expect(problems(ARR)).toEqual([]);
    expect(problems(STR)).toEqual([{ index: 2, message: 'f takes min or max of this value, so a string is invalid' }]);
    expect(problems({ k: 'arr', of: { k: 'rec', fields: new Map([['a', NUM], ['b', NUM]]) } })).toEqual([{ index: 2, message: 'f takes min or max of this array, which holds records { a, b }; pass a column, such as for r in … do r.a' }]);
    expect(problems({ k: 'arr', of: STR })).toEqual([{ index: 2, message: 'f takes min or max of this array, so its elements must be numbers: an element is a string, but a number is needed' }]);
  });
});

describe('checkCall', () => {
  it('gives the type of the result for these arguments', () => {
    const shape = new Map([['a', 'number'], ['z', 'string']] as const);
    expect(checkCall('f', example(), [shape, 'strings', 'number'])).toEqual({ result: new Map([['same', 'strings'], ['n', 'number']]), problems: [] });
  });

  it('reports each argument that does not fit, by its number without the hidden ones', () => {
    const { result, problems } = checkCall('f', example(), ['number', 'number', new Map([['q', 'number']])], 1);
    expect(result).toBe('unknown');
    expect(problems).toEqual([{ index: 0, message: 'argument 0 of f is a number, but a record with "a" is needed' }]);
  });

  it('reports min or max through the call only when every argument fits', () => {
    const record = new Map([['a', 'number']] as const);
    expect(checkCall('f', example(), [record, 'number', { rows: record }]).problems.map(p => p.message)).toEqual(['f takes min or max of this array, which holds records { a }; pass a column, such as for r in … do r.a']);
    expect(checkCall('f', example(), ['string', 'number', { rows: record }]).problems.map(p => p.index)).toEqual([0]);
  });

  it('takes an array whose elements are still open', () => {
    const sig = createSignature(new TypeStore(), [{ k: 'arr', of: STR }], STR, []);
    expect(checkCall('f', sig, ['empty'])).toEqual({ result: 'string', problems: [] });
  });
});

describe('showSignature', () => {
  it('stops after so many parts', () => {
    let t: Term = NUM;
    for (let i = 0; i < 40; i++) t = { k: 'rec', fields: new Map([['a', t], ['b', t]]) };
    const sig = createSignature(new TypeStore(), [], t, []);
    expect(showSignature(sig).length).toBeLessThan(3000);
    expect(showSignature(sig, 3)).toBe('() -> { a: { a: { a: …, b: … }, b: … }, b: … }');
  });
});
