import { describe, expect, it } from 'vitest';
import { EMPTY } from '../src/length-deps.js';
import { DocumentLengths } from '../src/length-documents.js';
import { Nesting } from '../src/length-nesting.js';
import { deeper, Env, type Place } from '../src/length-scope.js';
import { point, str, type Value } from '../src/length-values.js';
import { Work } from '../src/length-work.js';
import type { World } from '../src/length-world.js';
import type { Expr, ExprOf, Span } from '../src/types.js';

const span: Span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
const num = (value: number): Expr => ({ kind: 'num', value, span });
const ref = (name: string): Expr => ({ kind: 'ref', name, span });
const neg = (arg: Expr): Expr => ({ kind: 'neg', arg, span });
const nothing: World = { input: () => undefined, value: () => undefined, array: () => undefined, arrayInput: () => undefined };

/** Document names over an analysis of numbers, negation and names. Keeps the places where names are analysed. */
function reading(world: Partial<World>, budget = 1_000_000) {
  const work = new Work(budget), places: [string, Place][] = [];
  const root: Place = { env: Env.of([], work), guards: EMPTY, depth: 0, fns: new Set() };
  const value = (e: Expr, at: Place): Value | undefined => {
    if (!nesting.enter(at.depth)) return undefined;
    try {
      if (at.depth === 0) places.push([at.owner!, at]);
      if (e.kind === 'num') return point(e.value);
      if (e.kind === 'neg') { const v = value(e.arg, deeper(at)); return v?.k === 'num' ? point(-v.lo) : undefined; }
      return e.kind === 'ref' ? documents.read(e.name) : undefined;
    } finally { nesting.leave(); }
  };
  const nesting = new Nesting(work, value), documents = new DocumentLengths({ ...nothing, ...world }, value, nesting, work, root);
  return { work, documents, places, analysed: () => places.map(([name]) => name), read: (name: string) => nesting.start(() => documents.read(name)),
    referred: (name: string, e: Expr) => nesting.start(() => documents.referred(name, e)) };
}
/** v0 = 1, and each vN the one before it, below `levels` negations. */
const chain = (levels = 0): Partial<World> => ({ value: name => {
  const i = Number(name.slice(1));
  let e = i ? ref(`v${i - 1}`) : num(1);
  for (let l = 0; l < levels; l++) e = neg(neg(e));
  return e;
} });

describe('a document name', () => {
  it('is an input, an array input, a value, an array or a constant, in that order', () => {
    const all: World = { input: () => ({ range: { min: 1, max: 2 } }), arrayInput: () => ({}), value: () => 3, array: () => num(4) };
    const { input, arrayInput, value, array } = all;
    expect(reading(all).read('pi')).toMatchObject({ lo: 1, hi: 2 });
    expect(reading({ arrayInput, value, array }).read('pi')).toMatchObject({ k: 'arr', len: { min: 0, max: 256 } });
    expect(reading({ value, array }).read('pi')).toEqual(point(3));
    expect(reading({ array }).read('pi')).toEqual(point(4));
    expect(reading({}).read('pi')).toEqual(point(Math.PI));
    expect(reading({}).read('other')).toBeUndefined();
    expect(reading({ value: () => 'text' }).read('s')).toEqual(str(true));
    expect(reading({ value: () => 0 }).read('zero')).toEqual(point(0));
    expect(reading({ input, value: () => 0 }).analysed()).toEqual([]);
  });

  it('is analysed once, in document scope, as the owner of what is found there', () => {
    const { read, analysed, places } = reading(chain());
    expect([read('v2'), read('v2'), read('v1')]).toEqual([point(1), point(1), point(1)]);
    expect(analysed()).toEqual(['v2', 'v1', 'v0']);
    expect(places.every(([, at]) => at.depth === 0 && at.guards === EMPTY && at.fns.size === 0)).toBe(true);
  });

  it('is unknown while it is analysed, and remembered as unknown', () => {
    const { read, analysed } = reading({ value: () => ref('self') });
    expect([read('self'), read('self')]).toEqual([undefined, undefined]);
    expect(analysed()).toEqual(['self']);
  });

  it('is not remembered when the budget ran out', () => {
    const { read, analysed } = reading(chain(), 1);
    expect([read('v1'), read('v1')]).toEqual([undefined, undefined]);
    expect(analysed()).toEqual(['v1']);
    expect(read('v0')).toBeUndefined();
  });

  it('reads 100 names not analysed yet, one inside another, and no more until they are', () => {
    expect(reading(chain()).read('v99')).toEqual(point(1));
    const { read } = reading(chain());
    expect(read('v100')).toBeUndefined();
    // The name past the limit is not remembered as unknown.
    expect(read('v0')).toEqual(point(1));
    const inOrder = reading(chain());
    for (let i = 0; i < 300; i++) expect(inOrder.read(`v${i}`)).toEqual(point(1));
  });

  it('cuts the chain at the same name when its expressions are deep, so that names are put off', () => {
    // 21 expressions each: the fourth name is past 64, and is analysed from the entry point.
    const { read, analysed } = reading(chain(10));
    expect(read('v99')).toEqual(point(1));
    expect(analysed().length).toBeGreaterThan(100);
    expect(reading(chain(10)).read('v100')).toBeUndefined();
  });
});

describe('an array whose reference has its expression', () => {
  it('is analysed once by its name, and told apart from the arrays that the program has', () => {
    const { documents, referred, analysed } = reading({ array: name => (name === 'xs' ? num(1) : undefined) });
    expect([documents.hasArray('xs'), documents.hasArray('ys')]).toEqual([true, false]);
    expect([referred('ys', num(5)), referred('ys', num(6))]).toEqual([point(5), point(5)]);
    expect(analysed()).toEqual(['ys']);
  });

  it('is not remembered when the budget ran out', () => {
    const { referred, analysed, work } = reading({}, 5);
    const before = work.mark();
    for (let i = 0; i < 4; i++) work.visit();
    expect(referred('xs', neg(num(1)))).toBeUndefined();
    work.abandon(before);
    expect([referred('xs', neg(num(1))), analysed()]).toEqual([point(-1), ['xs', 'xs']]);
    const roomy = reading({});
    expect([roomy.referred('xs', neg(ref('xs'))), roomy.referred('xs', num(1))]).toEqual([undefined, undefined]);
  });

  it('is put off too when it is read too deep', () => {
    const work = new Work(1000), root: Place = { env: Env.of([], work), guards: EMPTY, depth: 0, fns: new Set() };
    let live = 0, deepest = 0;
    const value = (e: Expr, at: Place): Value | undefined => {
      if (!nesting.enter(at.depth)) return undefined;
      deepest = Math.max(deepest, ++live);
      try { return e.kind === 'arrayRef' ? documents.referred(e.name, e.cell.expr!) : point(1); } finally { live--; nesting.leave(); }
    };
    const nesting = new Nesting(work, value), documents = new DocumentLengths(nothing, value, nesting, work, root);
    let e: Expr = num(1);
    for (let i = 0; i < 300; i++) e = { kind: 'arrayRef', name: `a${i}`, cell: { expr: e }, span } satisfies ExprOf<'arrayRef'>;
    expect(nesting.start(() => value(e, root))).toEqual(point(1));
    expect(deepest).toBe(64);
  });
});
