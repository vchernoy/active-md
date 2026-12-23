/* Missing numbers (#547): the syntax of `none`, `??` and `isNone`, their types, and what they evaluate to. */
import { describe, expect, it } from 'vitest';
import { createSession, evaluate, parse } from '../src/index.js';

const program = (text: string) => parse([{ id: 'b', text }]);
/** Each error as `line:column [source] message`. */
const errors = (text: string) => program(text).diagnostics.filter(d => d.severity === 'error')
  .map(d => `${d.span.line}:${d.span.column} [${text.slice(d.span.start, d.span.end)}] ${d.message}`);
/** The result of a name of a document, or of an expression over it: a number, 'none', or 'error: message'. */
function value(text: string, expression: string): number | string {
  const p = program(text);
  expect(p.diagnostics.filter(d => d.severity === 'error').map(d => d.message), text).toEqual([]);
  const r = createSession(p).compile(expression, 'e', undefined, { missing: true }).evaluate();
  return r.kind === 'value' ? r.value : r.kind === 'none' ? 'none' : `error: ${r.message}`;
}

describe('syntax', () => {
  it('reads none, ??, a chain of ?? and a sign on an operand', () => {
    const doc = 'x = none\ny = 4';
    expect(value(doc, 'x')).toBe('none');
    expect(value(doc, 'x ?? 3')).toBe(3);
    expect(value(doc, 'y ?? 3')).toBe(4);
    expect(value(doc, 'x ?? none ?? 7')).toBe(7);
    expect(value(doc, 'x ?? -2')).toBe(-2);
    expect(value(doc, '-y ?? 1')).toBe(-4);
    expect(value(doc, '-x ?? -y ?? 1')).toBe(-4);
    expect(value(doc, '(x ?? 1) + 10')).toBe(11);
    expect(value(doc, 'x ?? (1 + 10)')).toBe(11);
    expect(value(doc, 'if y > 3 then x ?? 5 else 6')).toBe(5);
    expect(value(doc, 'max(x ?? 1, y)')).toBe(4);
    expect(value(doc, '[x ?? 8][0]')).toBe(8);
  });

  it('continues a line that ends or starts with ??', () => {
    expect(value('x = none\ny = x ??\n  5\nz = x\n  ?? 6', 'y * 10 + z')).toBe(56);
  });

  it('asks for parentheses around ?? next to any other operator, at the second operator', () => {
    const message = (expression: string) => errors(`x = none\ny = 1\nz = ${expression}`);
    expect(message('x ?? 0 + 10')).toEqual(['3:12 [+] "??" next to "+" needs parentheses: write (a ?? b) + c or a ?? (b + c)']);
    expect(message('y > x ?? 0')).toEqual(['3:11 [??] "??" next to ">" needs parentheses: write a > (b ?? c) or (a > b) ?? c']);
    expect(message('not x ?? 0')).toEqual(['3:11 [??] "??" next to "not" needs parentheses: write not (a ?? b) or (not a) ?? b']);
    expect(message('x ?? not y')).toEqual(['3:10 [not] "??" next to "not" needs parentheses: write a ?? (not b)']);
    for (const op of ['+', '-', '*', '/', '%', '^', '==', '!=', '<', '<=', '>', '>=', 'and', 'or', 'in', 'not in']) {
      expect(message(`x ?? y ${op} y`)[0], op).toBe(`3:12 [${op === 'not in' ? 'not' : op}] "??" next to "${op}" needs parentheses: write (a ?? b) ${op} c or a ?? (b ${op} c)`);
      expect(message(`y ${op} x ?? y`)[0], op).toContain(`[??] "??" next to "${op}" needs parentheses: write a ${op} (b ?? c) or (a ${op} b) ?? c`);
    }
    const withNone = '"??" gives a number, so it can\'t be next to "with"; use it inside the record, such as { n: x ?? 0 }';
    expect(message('x ?? y with { a: 1 }')).toEqual([`3:12 [with] ${withNone}`]);
    expect(message('y with { a: 1 } ?? y')).toEqual([`3:21 [??] ${withNone}`]);
    // The operator may be behind a sign, or several operands away.
    expect(message('x ?? -y ^ 2')[0]).toContain('"??" next to "^" needs parentheses');
    expect(message('-y ^ 2 ?? 1')[0]).toContain('"??" next to "^" needs parentheses');
    expect(message('x ?? y ?? 1 + 1')[0]).toContain('"??" next to "+" needs parentheses');
    expect(message('1 + -x ?? 1')[0]).toContain('"??" next to "+" needs parentheses');
  });

  it('stays an error in the other places a value can not be', () => {
    expect(errors('none = 1')).toEqual(['1:1 [none] "none" is a reserved word']);
    expect(errors('x = none(3)')).toEqual(['1:5 [none] "none" is a reserved word']);
    expect(errors('x = 1 ? 2')).toEqual(['1:7 [?] unexpected character "?"']);
    expect(errors('x = 1 ??')).toEqual(['1:9 [] the expression is incomplete']);
    expect(errors('x = ?? 1')).toEqual(['1:5 [??] unexpected "??"']);
    expect(errors('x = none.a')).toEqual(['1:5 [none] this value is a number, not a record, so it has no field "a"']);
  });

  it('keeps isNone usable as a name of the document', () => {
    expect(value('isNone = 5\ny = isNone + 1', 'y')).toBe(6);
    expect(value('fn isNone(x) x + 1\ny = isNone(4)', 'y')).toBe(5);
    expect(value('module m {\n  fn isNone(x) x + 1\n  y = isNone(4)\n  export { y }\n}', 'm.y')).toBe(5);
    expect(value('module isNone {\n  input a = 1\n  b = a + 1\n  export { b }\n}\ny = isNone({ a: 4 }).b', 'y')).toBe(5);
    expect(value('f = { isNone = 2; isNone * 3 }', 'f')).toBe(6);
    expect(errors('y = isNone()')).toEqual(['1:5 [isNone()] isNone takes 1 argument, got 0']);
    expect(errors('y = isNone(1, 2)')).toEqual(['1:5 [isNone(1, 2)] isNone takes 1 argument, got 2']);
  });
});

describe('types', () => {
  it('joins none with a number, and with nothing else, at the branch', () => {
    expect(errors('input c = 1\na = if c then 1 else none\nb = if(c, none, c > 1, 2, none)')).toEqual([]);
    expect(errors('input c = 1\na = if c then "yes" else none')).toEqual([`2:26 [none] none stands for a missing number, so it can't take the place of a string`]);
    expect(errors('input c = 1\na = if c then none else [1]')).toEqual([`2:15 [none] none stands for a missing number, so it can't take the place of an array`]);
    expect(errors('input c = 1\na = if c then { x: 1 } else none')).toEqual([`2:29 [none] none stands for a missing number, so it can't take the place of a record { x }`]);
    expect(errors('input c = 1\na = if c then { x: 1 } else { t = 2; none }')).toEqual([`2:29 [{ t = 2; none }] none stands for a missing number, so it can't take the place of a record { x }`]);
    expect(errors('a = [{ x: 1 }, none]')).toEqual([`1:16 [none] none stands for a missing number, so it can't take the place of a record { x }`]);
    expect(errors('a = [none, "b"]')).toEqual([`1:6 [none] none stands for a missing number, so it can't take the place of a string`]);
  });

  it('says the same inside a function', () => {
    expect(errors('fn f(c) if c then "yes" else none')).toEqual([`1:30 [none] none stands for a missing number, so it can't take the place of a string`]);
    expect(errors('fn f(c) if c then none else [1]')).toEqual([`1:19 [none] none stands for a missing number, so it can't take the place of an array`]);
    expect(errors('fn f(r) { x = r.a; if x then none else r }')).toEqual([`1:30 [none] none stands for a missing number, so it can't take the place of a record with "a"`]);
    expect(errors('fn f(s) s == "a" and s == none')[0]).toContain(`[none] none stands for a missing number, so it can't take the place of a string`);
  });

  it('takes only numbers on both sides of ?? and in isNone', () => {
    expect(errors('a = "x" ?? 1')).toEqual(['1:5 ["x"] a number is needed here; this is a string']);
    expect(errors('a = 1 ?? "x"')).toEqual(['1:10 ["x"] a number is needed here; this is a string']);
    expect(errors('a = isNone([1])')[0]).toContain('[[1]] this is an array');
    expect(errors('a = isNone({ x: 1 })')[0]).toContain('[{ x: 1 }] this is a record { x }');
    expect(errors('fn f(x) isNone(x)\na = f("s")')).toEqual(['2:7 ["s"] argument 1 of f is a string, but a number is needed']);
  });
});

describe('evaluation', () => {
  it('passes a missing number through arithmetic and built-ins', () => {
    for (const e of ['x + 1', '1 - x', 'x * 0', 'x - x', 'x ^ 0', '0 * x', '1 ^ x', 'x / 2', '2 / x', 'x % 2', '-x', '-(-x)',
      'sqrt(x)', 'abs(x)', 'round(x)', 'round(1.23, x)', 'round(x, 99)', 'min(x, 1)', 'max(1, 2, x)', 'min(x)', 'rand(x)', 'randInt(1, x, 3)', 'atan2(x, 1)', 'even(x)', 'if 1 then x else 2'])
      expect(value('x = none', e), e).toBe('none');
  });

  it('keeps an error that evaluation reaches', () => {
    const doc = 'input zero = 0\nx = none';
    expect(value(doc, '1 / zero + x')).toBe('error: division by zero');
    expect(value(doc, 'x + 1 / zero')).toBe('error: division by zero');
    expect(value(doc, 'min(x, 1 / zero)')).toBe('error: division by zero');
    expect(value(doc, 'min(sqrt(zero - 1), x)')).toBe('error: sqrt of a negative number');
    expect(value(doc, '(1 / zero) ?? 3')).toBe('error: division by zero');
    expect(value(doc, 'isNone(1 / zero)')).toBe('error: division by zero');
    // Dividing by zero is an error whatever is divided.
    expect(value(doc, 'x / zero')).toBe('error: division by zero');
    expect(value(doc, 'x % zero')).toBe('error: remainder of division by zero');
  });

  it('never turns an error of an empty array or an index into none', () => {
    const doc = 'input n = 0 in 0..5\nxs = range(1, n)\nfn at(ys, i) ys[i]';
    expect(value(doc, 'mean(xs) ?? 1')).toBe('error: mean of an empty array');
    expect(value(doc, 'max(xs) ?? 1')).toBe('error: max of an empty array');
    expect(value(doc, 'at([1, 2], n + 7) ?? 1')).toContain('error: index 7 is outside the array');
  });

  it('evaluates the right side of ?? only when it is needed', () => {
    expect(value('input a = 1', 'a ?? (1 / 0)')).toBe(1);
    expect(value('input a = 1', 'none ?? (1 / (a - 1))')).toBe('error: division by zero');
    // The right side costs no steps either.
    const p = program('input n = 9000 in 0..9000\ny = n ?? sum(range(1, n))');
    expect(evaluate(p, new Map(), { maxSourceLength: 1000, maxDefinitions: 10, maxSteps: 100, maxDepth: 200 }).get('y')).toEqual({ kind: 'value', value: 9000 });
  });

  it('gives 1 or 0 from isNone', () => {
    expect(value('x = none', 'isNone(x)')).toBe(1);
    expect(value('x = none', 'isNone(x ?? 1)')).toBe(0);
    expect(value('input a = 3', 'isNone(a) + isNone(a + none) * 10')).toBe(10);
  });

  it('holds missing numbers in records, arrays, loops and functions', () => {
    const doc = `fn avg(xs) if len(xs) == 0 then none else mean(xs)
fn half(x) x / 2
input n = 0 in 0..4
r = { a: avg(range(1, n)), b: 2 }
s = r with { b: none }
xs = [1, r.a, 3]
present = for x in xs if not isNone(x) then x
doubled = for x in xs do x * 2
f = fold t = 0 for x in xs do t + x
last = fold t = none for x in xs do x
run = scan t = none for x in [1, 2] do (t ?? 0) + x`;
    expect(['r.a', 'r.b', 's.b', 'half(r.a)', 'xs[1]', 'len(xs)', 'len(present)', 'sum(present)', 'f', 'last', 'run[1]', 'doubled[2]'].map(e => value(doc, e)))
      .toEqual(['none', 2, 'none', 'none', 'none', 3, 2, 4, 'none', 3, 3, 6]);
    expect(value(doc.replace('n = 0', 'n = 2'), 'f')).toBe(5.5);
  });

  it('counts a missing number like any value, within the usual limits', () => {
    const p = program('xs = for i in range(1, 9999) do none\ny = len(xs)\nz = sum(for x in xs if not isNone(x) then x)');
    expect(p.diagnostics).toEqual([]);
    const out = evaluate(p, new Map(), { maxSourceLength: 1000, maxDefinitions: 10, maxSteps: 2000, maxDepth: 200 });
    expect(out.get('z')).toMatchObject({ kind: 'error', message: 'the calculation took too many steps (limit 2000)' });
  });
});
