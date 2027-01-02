import { describe, expect, it } from 'vitest';
import { parse } from '../src/index.js';
import { missingIn } from '../src/missing.js';
import { PRESENT } from '../src/missing-values.js';
import { brief } from './missing-parts.js';

/** What can be missing in each kind of expression, and the decisions that it makes. x, r.a, rs[…].a and xs[…] can be missing; n can't. */
const DOC = `input n = 1 in 0..9
x = if n then n else none
r = { a: x, b: 1 }
xs = [1, x]
rs = [r, { a: 1, b: 2 }]
fn same(v) v
fn pair(v, w) { a: v, b: w }
fn big(v) v > 1
fn bigger(v) big(v + 1)
fn clean(vs) for v in vs if not isNone(v) then v
module m {
  input p = 1
  q = if p > 1 then none else p
  export { q }
}
`;
/** What `v = source` can be, and the problems in it. */
function analyse(source: string): { value: string; problems: string[] } {
  const program = parse([{ id: 'b', text: `${DOC}v = ${source}` }]), { names } = missingIn(program)!;
  const fields = [...names].filter(([name]) => name.startsWith('v.'));
  return {
    // A record is defined field by field.
    value: fields.length ? `{ ${fields.map(([name, f]) => `${name.slice(2)}: ${brief(f)}`).join(', ')} }` : brief(names.get('v') ?? PRESENT),
    problems: program.diagnostics.filter(d => d.severity === 'error').map(d => d.message.replace(/; .*/, '')),
  };
}

describe('what can be missing in', () => {
  it.each([
    // Names and numbers.
    ['n', '-'], ['none', '?'], ['x', '?'], ['xs', '[?]'], ['r', '{ a: ? }'], ['-x', '?'], ['n + x', '?'], ['n ^ 2', '-'],
    // `??` gives its right side, whatever the left one is.
    ['x ?? 1', '-'], ['x ?? none', '?'], ['n ?? none', '-'],
    // Tests and comparisons are never missing, even where they are refused.
    ['n > 1', '-'], ['x > 1', '-'], ['not n', '-'], ['n and n', '-'], ['isNone(x)', '-'],
    // Both branches count, whatever the condition is.
    ['if 1 then n else none', '?'], ['if(n, 1, n > 1, x, 3)', '?'], ['if isNone(x) then 0 else x', '-'], ['if n then { a: 1, b: x } else r', '{ a: ?, b: ? }'],
    // Blocks.
    ['{ t = x; t + 1 }', '?'], ['{ t = x; u = 1; u }', '-'], ['{ x = 1; x }', '-'], ['{ t = x; u = t; u }', '?'], ['{ { a, b } = r; a }', '?'], ['{ { a, b } = r; b }', '-'],
    // Records.
    ['r.a', '?'], ['r.b', '-'], ['{ a: n, b: { c: x, d: 1 } }', '{ b.c: ? }'], ['r with { a: 1 }', '-'], ['r with { b: x }', '{ a: ?, b: ? }'], ['{ a: 1, b: 2 } with r', '{ a: ? }'], ['(same(r) with { a: n }).a', '-'],
    // Arrays.
    ['[n, 1]', '-'], ['[n, x]', '[?]'], ['xs[0]', '?'], ['[xs, [1]][0]', '[?]'], ['rs[0].a', '?'], ['rs[0].b', '-'], ['for i in xs do i', '[?]'], ['for i in xs do 1', '-'], ['for i in xs if not isNone(i) then i', '-'], ['for i in rs do i.b', '-'],
    // A fold over no elements gives its initial value; a scan gives only what its steps do.
    ['fold s = none for i in [1, 2] do 1', '?'], ['scan s = none for i in [1, 2] do 1', '-'], ['scan s = 1 for i in xs do i', '[?]'], ['fold s = { a: 1, b: 1, c: 1 } for i in [1] do { a: s.b, b: s.c, c: none }', '{ a: ?, b: ?, c: ? }'],
    // Calls.
    ['same(x)', '?'], ['same(n)', '-'], ['pair(x, 1)', '{ a: ? }'], ['pair(1, x).a', '-'], ['clean(xs)', '-'], ['m().q', '?'],
    ['max(n, x)', '?'], ['round(x)', '?'], ['abs(n)', '-'], ['len(xs)', '-'], ['sum(clean(xs))', '-'], ['range(1, n)', '-'],
  ])('%s: %s', (source, value) => { expect(analyse(source).value).toBe(value); });
});

describe('the decision of', () => {
  const X = '"x" can be missing, and';
  it.each([
    ['not x', `${X} "not" needs a number`],
    ['x and n', `${X} "and" needs a number`],
    ['n or x', `${X} "or" needs a number`],
    ['x < n', `${X} "<" can't compare a missing number`],
    ['n in xs', `"xs[…]" can be missing, and "in" can't compare a missing number`],
    ['x == none', `none can't be compared`],
    ['if x then 1 else 2', `${X} a condition needs a number`],
    ['if(n, 1, x, 2, 3)', `${X} a condition needs a number`],
    ['[1, 2][x]', `${X} an index needs a number`],
    ['for i in xs if i then 1', '"i" can be missing, and a condition needs a number'],
    ['range(x, 3)', `${X} range needs numbers`],
    ['{ t = text(x, "int"); len([1]) }', `${X} text needs a number`],
    ['{ { a } = { a: if x then 1 else 2 }; a }', `${X} a condition needs a number`],
    ['{ t = x; u = t; u > 1 }', `"u" can be missing, and ">" can't compare a missing number`],
    ['sum(xs)', 'an element of "xs" can be missing, and sum needs numbers'],
    ['max([x, 1])', 'an element of this array can be missing, and max needs numbers'],
    ['big(x)', 'in big(…): "v" can be missing, and ">" can\'t compare a missing number'],
    ['bigger(x)', 'in bigger(…), through big(…): "v" can be missing, and ">" can\'t compare a missing number'],
    // What the input does in the module isn't reported again.
    ['m({ p: x }).q', `${X} the input "p" of m needs a value`],
  ])('%s is refused', (source, message) => { expect(analyse(source).problems).toEqual([message]); });

  it.each([
    ['the right side of and', 'not isNone(x) and x > 1'], ['the right side of or', 'isNone(x) or x > 1'], ['a later branch', 'if(isNone(x), 1, x > 1, 2, 3)'],
    ['a filter', 'for i in xs if not isNone(i) and i > 1 then i'], ['the body of a filtered loop', 'for i in xs if not isNone(i) then i > 1'],
  ])('a number that was tested is accepted in %s', (_where, source) => { expect(analyse(source).problems).toEqual([]); });

  it('a field that nothing reads is not made', () => {
    expect(analyse('{ a: 1, b: x > 1 }.a').problems).toEqual([]);
  });

  it('both sides of a comparison are told, the left one first', () => {
    expect(analyse('x == r.a').problems).toEqual([`${X} "==" can't compare a missing number`, `"r.a" can be missing because "x" can be missing, and "==" can't compare a missing number`]);
  });
});

describe('a call of a function with an error (#926)', () => {
  const messages = (...lines: string[]) => parse([{ id: 'b', text: ['z = none', ...lines].join('\n') }]).diagnostics.map(d => `${d.span.line}: ${d.message.replace(/; .*/, '')}`);

  it.each([
    ['a condition', 'fn f(a) a + w', 'v = if f(z) > 1 then 1 else 2'],
    ['an index', 'fn f(a) a + w', 'v = [1, 2][f(z)]'],
    ['a function with the name of a built-in', 'fn range(a) a + w', 'v = if range(z) then 1 else 2'],
    ['the state of a loop', 'fn f({ a, b }) a + b + w', 'v = fold x = 0 for y in [1, 2] do f({ a: z, b: x })'],
    ['the state of a scan', 'fn f({ a, b }) a + b + w', 'v = scan x = 0 for y in [1, 2] do f({ a: z, b: x })'],
  ])('has only the message of the function in %s', (_where, fn, call) => {
    expect(messages(fn, call)).toEqual(['2: unknown name "w"']);
  });

  it('is not the cause that the message of another number names', () => {
    expect(messages('fn f(a) a + w', 'y = none', 'v = if f(z) + y > 1 then 1 else 2')).toEqual(['2: unknown name "w"', '4: this number can be missing because "y" can be missing, and ">" can\'t compare a missing number']);
    expect(messages('fn f(a) a + 1', 'y = none', 'v = if abs(z) + y > 1 then 1 else 2')).toEqual(['4: this number can be missing because "z" can be missing, and ">" can\'t compare a missing number']);
  });

  it('still has the problems of its arguments', () => {
    expect(messages('fn f(a) a + w', 'v = f(if z then 1 else 2)')).toEqual(['2: unknown name "w"', '3: "z" can be missing, and a condition needs a number']);
  });
});
