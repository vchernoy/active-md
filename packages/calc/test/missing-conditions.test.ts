import { describe, expect, it } from 'vitest';
import { narrow } from '../src/missing-conditions.js';
import { inside, type Place } from '../src/missing-scope.js';
import { MISSING, UNSURE } from '../src/missing-values.js';
import type { Expr, ExprOf } from '../src/types.js';
import { brief, documentScope, left, parts } from './missing-parts.js';
import { at, num, ref } from './resolving.js';

const isNone = (arg: Expr): ExprOf<'call'> => ({ kind: 'call', fn: 'isNone', args: [arg], span: at(0) });
const not = (arg: Expr): Expr => ({ kind: 'not', arg, span: at(0) });
const bin = (op: 'and' | 'or' | '>', a: Expr, b: Expr): Expr => ({ kind: 'bin', op, left: a, right: b, span: at(0) });
const field = (of: Expr, name: string): Expr => ({ kind: 'field', of, name, nameSpan: at(0), span: at(0) });

/** x, y and r.a.b can be missing, and r.c; `local` is a local. */
function scope() {
  const cx = parts(100), { names, values } = cx;
  names.define('x', MISSING);
  names.define('y', MISSING);
  names.define('unsure', UNSURE);
  names.define('r', values.recordOf(new Map([['a', values.recordOf(new Map([['b', MISSING]]))], ['c', MISSING]])));
  const root = inside(documentScope(), new Map([['local', MISSING]]));
  return { cx, root, read: (name: string, place: Place) => brief(names.read(name, place)) };
}
/** What is known of `name` where `c` is `truth`. */
function after(c: Expr, truth: boolean, name: string): string {
  const { cx, root, read } = scope();
  return read(name, narrow(c, truth, root, cx));
}

describe('a test of isNone', () => {
  it('rules a missing number out where it is false, and where its not is true', () => {
    expect([after(isNone(ref('x')), false, 'x'), after(isNone(ref('x')), true, 'x')]).toEqual(['-', '?']);
    expect([after(not(isNone(ref('x'))), true, 'x'), after(not(isNone(ref('x'))), false, 'x')]).toEqual(['-', '?']);
    expect(after(not(not(isNone(ref('x')))), false, 'x')).toBe('-');
    expect([after(isNone(ref('local')), false, 'local'), after(isNone(ref('unsure')), false, 'unsure')]).toEqual(['-', '-']);
    expect(after(isNone(ref('x')), false, 'y')).toBe('?');
  });

  it('of a field leaves the others', () => {
    expect(after(isNone(field(field(ref('r'), 'a'), 'b')), false, 'r')).toBe('{ c: ? }');
    expect(after(isNone(field(ref('r'), 'c')), false, 'r')).toBe('{ a: { b: ? } }');
  });

  it('of anything but a name or a field of one says nothing', () => {
    const { cx, root } = scope();
    const index: Expr = { kind: 'index', of: ref('x'), index: num(0), span: at(0) };
    for (const c of [isNone(num(1)), isNone(index), isNone(field(index, 'a')), bin('>', ref('x'), num(1)), ref('x'), { ...isNone(ref('x')), target: { name: 'isNone' } as never }, { ...isNone(ref('x')), fn: 'other' }])
      for (const truth of [true, false]) expect(narrow(c, truth, root, cx)).toBe(root);
  });

  it('of a number that is there changes nothing', () => {
    const { cx, root } = scope();
    expect(narrow(isNone(ref('other')), false, root, cx)).toBe(root);
  });
});

describe('two tests', () => {
  const x = isNone(ref('x')), y = isNone(ref('y'));
  const both = (c: Expr, truth: boolean) => [after(c, truth, 'x'), after(c, truth, 'y')];
  it('are both known when and is true, and when or is false', () => {
    expect(both(bin('and', not(x), not(y)), true)).toEqual(['-', '-']);
    expect(both(bin('or', x, y), false)).toEqual(['-', '-']);
    expect(both(not(bin('or', x, y)), true)).toEqual(['-', '-']);
  });
  it('are not known otherwise', () => {
    expect(both(bin('and', x, y), false)).toEqual(['?', '?']);
    expect(both(bin('or', not(x), not(y)), true)).toEqual(['?', '?']);
  });
});

it('a step is taken for each part of a condition that is read', () => {
  const unread = left(scope().cx.steps);
  const taken = (c: Expr, truth: boolean): number => { const { cx, root } = scope(); narrow(c, truth, root, cx); return unread - left(cx.steps); };
  expect(taken(num(1), true)).toBe(1);
  // The last one is for the locals, where the name is looked for.
  expect(taken(not(isNone(ref('x'))), true)).toBe(3);
  expect(taken(bin('and', num(1), num(1)), true)).toBe(3);
  expect(taken(bin('and', num(1), num(1)), false)).toBe(1);
});
