import { describe, expect, it } from 'vitest';
import { Needs } from '../src/missing-needs.js';
import { inside } from '../src/missing-scope.js';
import { MISSING, PRESENT, UNSURE, type Missing } from '../src/missing-values.js';
import type { Expr, ExprOf } from '../src/types.js';
import { documentScope, left, messages, parts } from './missing-parts.js';
import { at, none, num, ref } from './resolving.js';

const bin = (op: ExprOf<'bin'>['op'], a: Expr, b: Expr): Expr => ({ kind: 'bin', op, left: a, right: b, span: at(0) });
const call = (fn: string, ...args: Expr[]): ExprOf<'call'> => ({ kind: 'call', fn, args, span: at(0) });
const TEST = '; give it a value with ??, or name it and test isNone(name) first';

/** A document where x and @0:rate can be missing, y because x can, and z because @0:rate can. */
function needs(limit = 1000) {
  const p = parts(limit);
  for (const name of ['x', 'y', 'z', '@0:rate', '#param0']) p.names.define(name, MISSING);
  p.names.blame('y', 'x');
  p.names.blame('z', '@0:rate');
  return { ...p, needs: new Needs(p.names, p.steps, ['rates']) };
}
const why = (e: Expr | undefined, v: Missing, local?: string): string =>
  needs().needs.explain(e, v, local ? inside(documentScope(), new Map([[local, v]])) : documentScope(), 'it needs a number');

it('a value that is there is accepted, and another is reported at the expression', () => {
  const { needs: n } = needs(), root = documentScope();
  n.check(ref('x', 4), PRESENT, root, 'it needs a number');
  expect(messages(root)).toEqual([]);
  n.check(ref('x', 4), MISSING, root, 'it needs a number');
  expect(messages(root)).toEqual(['4: "x" can be missing, and it needs a number; use x ?? 0, or test isNone(x) first']);
});

describe('the message', () => {
  const { values } = parts();
  const arrayOfA = values.arrayOf(values.recordOf(new Map([['a', MISSING]])));

  it('says what can be missing, and how to test it', () => {
    expect(why(none(), MISSING)).toBe('none is a missing number, and it needs a number');
    expect(why(ref('r'), values.recordOf(new Map([['a', MISSING]])))).toBe('"r.a" can be missing, and it needs a number; use r.a ?? 0, or test isNone(r.a) first');
    // An element has no name of its own to test.
    expect(why(ref('rs'), arrayOfA)).toBe(`"rs[…].a" can be missing, and it needs a number${TEST}`);
    expect(why(num(1), arrayOfA)).toBe(`an element can be missing, and it needs a number${TEST}`);
    expect(why(num(1), values.recordOf(new Map([['a', MISSING]])))).toBe(`the field "a" can be missing, and it needs a number${TEST}`);
    expect(why({ kind: 'field', of: call('f'), name: 'b', nameSpan: at(0), span: at(0) }, MISSING)).toBe(`the field "b" can be missing, and it needs a number${TEST}`);
    expect(why(num(1), MISSING)).toBe(`this number can be missing, and it needs a number${TEST}`);
    expect(why(undefined, MISSING)).toBe(`this number can be missing, and it needs a number${TEST}`);
  });

  it('says when the analysis gave up', () => {
    expect(why(ref('x'), UNSURE)).toBe(`calc can't tell whether "x" can be missing, and it needs a number`);
    expect(why(num(1), UNSURE)).toBe(`calc can't tell whether this number can be missing, and it needs a number`);
  });

  it('names the cause: of a document name, not of a local that hides it', () => {
    expect(why(ref('y'), MISSING)).toBe('"y" can be missing because "x" can be missing, and it needs a number; use y ?? 0, or test isNone(y) first');
    expect(why(ref('y'), MISSING, 'y')).toBe('"y" can be missing, and it needs a number; use y ?? 0, or test isNone(y) first');
    expect(why(bin('+', num(1), ref('y')), MISSING)).toBe(`this number can be missing because "y" can be missing, and it needs a number${TEST}`);
    // A private name of a library is told with its module, unless it is in the text of that module.
    expect(why(ref('z'), MISSING)).toBe('"z" can be missing because "rates.rate" can be missing, and it needs a number; use z ?? 0, or test isNone(z) first');
    expect(why(bin('+', num(1), ref('@0:rate')), MISSING)).toBe(`this number can be missing because "rate" can be missing, and it needs a number${TEST}`);
  });

  it('quotes only the start of a long name', () => {
    const name = 'n'.repeat(200), cut = `${'n'.repeat(79)}…`;
    expect(why(ref(name), MISSING)).toBe(`"${cut}" can be missing, and it needs a number; use ${cut} ?? 0, or test isNone(${cut}) first`);
  });
});

describe('the source of a missing number', () => {
  const sourceOf = (e: Expr): string | undefined => needs().needs.sourceOf(e, inside(documentScope(), new Map([['local', MISSING], ['x2', PRESENT]])));
  it.each<[string, Expr, string | undefined]>([
    ['a name', ref('x'), 'x'],
    ['a local', ref('local'), 'local'],
    ['a name that is there', ref('x2'), undefined],
    ['a name that nobody wrote', ref('#param0'), undefined],
    ['a minus', { kind: 'neg', arg: ref('x'), span: at(0) }, 'x'],
    ['arithmetic, from the left', bin('*', bin('+', num(1), ref('y')), ref('x')), 'y'],
    ['a comparison, which is never missing', bin('>', ref('x'), num(1)), undefined],
    ['the right side of ??', { kind: 'coalesce', left: ref('x'), right: ref('y'), span: at(0) }, 'y'],
    ['a built-in', call('max', num(1), ref('x')), 'x'],
    ['isNone', call('isNone', ref('x')), undefined],
    ['a function of the document, whose arguments are not all', { ...call('f', ref('x')), target: { name: 'f' } as never }, undefined],
    ['an array', { kind: 'array', items: [num(1), ref('x')], span: at(0) }, 'x'],
    ['the branches of an if, not its conditions', { kind: 'if', args: [ref('y'), num(1), ref('y'), ref('x'), num(2)], span: at(0) }, 'x'],
    ['the else of an if', { kind: 'if', args: [ref('y'), num(1), ref('x')], span: at(0) }, 'x'],
    ['a field', { kind: 'field', of: ref('x'), name: 'a', nameSpan: at(0), span: at(0) }, undefined],
  ])('is looked for in %s', (_what, e, name) => { expect(sourceOf(e)).toBe(name); });

  it('takes a step for each expression that it reads, and for the scopes of a name', () => {
    const { needs: n, steps } = needs(100);
    n.sourceOf(bin('+', num(1), ref('x')), inside(documentScope(), new Map()));
    expect(100 - left(steps)).toBe(3 + 1);
  });
});
