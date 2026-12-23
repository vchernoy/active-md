/*
 * `if E then E else E` (#222): a keyword form of `if`, next to the call form `if(c, a, b)`. The
 * condition and branches are any expression (numbers, blocks, records, another if); the
 * else-branch extends to the end of the expression; `then` and `else` are reserved words.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse, parseExpression, type Expr, type Program } from '../src/index.js';

const program = (text: string) => parse([{ id: 'b', text }]);
const get = (p: Program, name: string) => createSession(p).get(name);
const num = (value: number) => ({ kind: 'value', value });
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error');
const expr = (p: Program, name: string): Expr => {
  const d = p.definitions.find(x => x.name === name)!;
  if (d.kind !== 'value') throw new Error('not a value');
  return d.expr;
};
/** Evaluate `v = <text>` after `prelude`, expecting no diagnostics. */
function v(text: string, prelude = ''): unknown {
  const p = program(`${prelude}${prelude ? '\n' : ''}v = ${text}`);
  expect(p.diagnostics, text).toEqual([]);
  return get(p, 'v');
}

describe('if then else: form and evaluation', () => {
  it('chooses a branch by a numeric condition', () => {
    expect(v('if age < 100 then 100 else 200', 'age = 50')).toEqual(num(100));
    expect(v('if age < 100 then 100 else 200', 'age = 150')).toEqual(num(200));
    expect(v('if 0 then 1 else 2')).toEqual(num(2));
    expect(v('if 2.5 then 1 else 2')).toEqual(num(1));
  });

  it('takes blocks, records and blocks as the condition', () => {
    expect(v('if age < 100 then {\n  x = 100\n  2*x\n} else {\n  x = 200\n  x + 50\n}', 'age = 150')).toEqual(num(250));
    expect(v('(if age < 100 then { a: 1, b: 2 } else { a: 3, b: 4 }).b', 'age = 150')).toEqual(num(4));
    expect(v('if { m = base + 200; base < m } then 1 else 0', 'base = 10')).toEqual(num(1));
  });

  it('puts then and else on their own lines (#361)', () => {
    expect(v('if age < 100\n  then { x = 100; 2*x }\n  else { x = 200; x + 50 }', 'age = 50')).toEqual(num(200));
    expect(v('if age < 100 then 1\nelse 2', 'age = 150')).toEqual(num(2));
  });

  it('chains else if into one multi-branch if', () => {
    const text = 'if s > 90 then 5\n  else if s > 75 then 4\n  else if s > 60 then 3\n  else 2';
    for (const [s, grade] of [[95, 5], [80, 4], [65, 3], [10, 2]] as const) expect(v(text, `s = ${s}`)).toEqual(num(grade));
    const p = program(`input s = 80\nv = ${text}`);
    const e = expr(p, 'v');
    expect(e.kind).toBe('if');
    expect(e.kind === 'if' && e.args.length).toBe(7);
  });

  it('reads a long else if chain without the nesting limit, as the call form (#363 review)', () => {
    const chain = (n: number) => Array.from({ length: n }, (_, i) => `if s == ${i} then ${i}`).join(' else ') + ' else -1';
    for (const n of [300, 1500]) {
      const p = program(`input s = ${n - 1}\nv = ${chain(n)}`);
      expect(p.diagnostics, String(n)).toEqual([]);
      expect(get(p, 'v'), String(n)).toEqual(num(n - 1));
      const e = expr(p, 'v');
      expect(e.kind === 'if' && e.args.length, String(n)).toBe(2 * n + 1);
    }
    // An else-branch in the call form, or in parentheses, is a nested if, not part of the chain.
    expect(v('if 1 then 2 else if(0, 3, 4)')).toEqual(num(2));
    expect(v('if 0 then 2 else if 0 then 3 else (if 1 then 4 else 5)')).toEqual(num(4));
    const nested = expr(program('input s = 0\nv = if s then 2 else (if(s, 3, 4))'), 'v');
    expect(nested.kind === 'if' && nested.args.length).toBe(3);
  });

  it('costs the same steps as the call form it is written as (#363 review)', () => {
    const limits = { ...DEFAULT_LIMITS, maxSteps: 4 };
    const run = (text: string) => createSession(program(`input s = 0\nv = ${text}`), limits).get('v');
    const tooMany = { kind: 'error', message: expect.stringContaining('too many steps') };
    // Explicitly nested: the same budget is exceeded however it is spelled.
    for (const text of ['if(s, 10, if(s, 20, 30))', 'if s then 10 else (if(s, 20, 30))', 'if s then 10 else if(s, 20, 30)', 'if s then 10 else (if s then 20 else 30)'])
      expect(run(text), text).toMatchObject(tooMany);
    // A direct chain is one multi-branch if, as its call form.
    for (const text of ['if(s, 10, s, 20, 30)', 'if s then 10 else if s then 20 else 30']) expect(run(text), text).toEqual(num(30));
  });

  it('extends the else-branch to the end of the expression', () => {
    expect(v('1 + if c then 2 else 3 * 4', 'c = 0')).toEqual(num(13));
    expect(v('if c then 1 else 2 + 1', 'c = 1')).toEqual(num(1));
    expect(v('(if c then 1 else 2) + 1', 'c = 0')).toEqual(num(3));
    expect(v('if c then -5 else 10', 'c = 1')).toEqual(num(-5));
    // A field after the else-branch reads that branch: here a type error, not a silent change.
    expect(errors(program('v = if 0 then { a: 1 } else { a: 2 }.a')).map(d => d.message)).toEqual(['the branches of if must all be records with the same fields, or all numbers']);
  });

  it('evaluates only the chosen branch', () => {
    expect(v('if 0 then 1/0 else 2')).toEqual(num(2));
    expect(get(program('v = if 1 then 1/0 else 2'), 'v')).toMatchObject({ kind: 'error', message: 'division by zero' });
  });

  it('works in function bodies, blocks, inputs and bindings', () => {
    const p = program('input n = -3 in -10..10\nfn mag(x) if x < 0 then -x else x\nv = mag(n)\nw = { t = n * 2; if t > 0 then t else 0 }');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect([s.get('v'), s.get('w')]).toEqual([num(3), num(0)]);
    s.set('n', 4);
    expect([s.get('v'), s.get('w')]).toEqual([num(4), num(8)]);
    const b = parseExpression(p, 'if n > 0 then 1 else 0');
    expect(b.diagnostics).toEqual([]);
  });
});

describe('if then else: compatibility with if(…) and names', () => {
  it('does not take a comma inside brackets for the call form', () => {
    expect(v('if (x in [1, 2]) then 10 else 20', 'x = 2')).toEqual(num(10));
    expect(v('if (x in [1, 2]) then 10 else 20', 'x = 3')).toEqual(num(20));
    expect(v('if ([4, 5, 6][1] == 5) then 1 else 0')).toEqual(num(1));
    expect(v('if (len([[1, 2], [3]]) == 2) then 1 else 0')).toEqual(num(1));
    // A comma outside the brackets still makes it the call form.
    expect(v('if(x in [1, 2], 10, 20)', 'x = 2')).toEqual(num(10));
    expect(v('if([1, 2][0] == 1, [7, 8][1], 0)')).toEqual(num(8));
    // An unclosed bracket stays an error and ends.
    expect(errors(program('x = 1\nv = if (x in [1, 2) then 1 else 2')).length).toBeGreaterThan(0);
  });

  it('keeps the call form when the parentheses hold a comma', () => {
    expect(v('if(0, 2, 3)')).toEqual(num(3));
    expect(v('if (1, 2, 3)')).toEqual(num(2));
    expect(v('if(0, 1, 0, 2, 3)')).toEqual(num(3));
    expect(v('if (max(1, 2) > 1, 7, 8)')).toEqual(num(7));
  });

  it('reads a parenthesized condition without a comma as the keyword form', () => {
    expect(v('if (x + 1) * 2 > 3 then 1 else 0', 'x = 2')).toEqual(num(1));
    expect(v('if (max(1, 2) > 1) then 1 else 0')).toEqual(num(1));
  });

  it('reserves then and else, like if and fn', () => {
    const cases: [string, number][] = [['then = 2', 1], ['else = 3', 1], ['fn then(x) x', 4], ['fn f(else) 1', 6], ['v = { then = 1; then }', 7], ['p = { a: 1 }\n{ a: else } = p', 6], ['r = { then: 1 }', 7]];
    for (const [text, column] of cases) {
      const found = errors(program(text));
      expect(found.map(d => d.message), text).toContain(`"${text.includes('else') ? 'else' : 'then'}" is a reserved word`);
      expect(found.find(d => /reserved/.test(d.message))!.span, text).toMatchObject({ column });
    }
    expect(errors(program('v = then + 1')).map(d => d.message)).toEqual(['"then" is a reserved word']);
  });
});

describe('if then else: errors and positions', () => {
  it('reports a missing then, else or branch where it is expected', () => {
    const cases: [string, string, number][] = [
      ['v = if 1 2 else 3', 'expected "then" after the condition: if condition then a else b', 10],
      ['v = if 1 then 2', 'expected "else": an if needs both branches, if condition then a else b', 16],
      ['v = if 1 then 2 then 3', 'expected "else": an if needs both branches, if condition then a else b', 17],
      ['v = if 1 then 2 else', 'the expression is incomplete', 21],
      ['v = if then 2 else 3', '"then" is a reserved word', 8],
      ['v = if', 'the expression is incomplete', 7],
      ['v = if (1) 2', 'expected "then" after the condition: if condition then a else b, or if(condition, a, b)', 12],
      ['v = if(1)', 'expected "then" after the condition: if condition then a else b, or if(condition, a, b)', 10],
    ];
    for (const [text, message, column] of cases) {
      const found = errors(program(text));
      expect(found.map(d => d.message), text).toEqual([message]);
      expect(found[0]!.span, text).toMatchObject({ line: 1, column });
    }
  });

  it('says which if took a "then = …" or "else = …" line, as the words are reserved', () => {
    const cases: [string, string, number, number?][] = [
      ['x = if 1 then 2\nelse = 3\nv = 4', '"else" is a reserved word, so "else = …" can\'t define it; it was read as the else of the if on line 1, which has no else branch yet', 2],
      ['x = if 1\nthen = 3\nv = 4', '"then" is a reserved word, so "then = …" can\'t define it; it was read as the then of the if on line 1, which has no then branch yet', 2],
      ['a = 1\nx = if 1 then 2\nelse = 3\nv = 4', '"else" is a reserved word, so "else = …" can\'t define it; it was read as the else of the if on line 6, which has no else branch yet', 3, 5],
    ];
    for (const [text, message, line, first] of cases) {
      const p = parse([{ id: 'b', text, ...(first ? { line: first } : {}) }]);
      expect(errors(p), text).toEqual([expect.objectContaining({ message, span: expect.objectContaining({ line, column: 1 }) })]);
      expect(get(p, 'v'), text).toEqual(num(4));
    }
    // After a complete if, the word is simply reserved.
    expect(errors(program('x = if 1 then 2 else 3\nelse = 4')).map(d => d.message)).toEqual(['"else" is a reserved word']);
  });

  it('keeps the call form\'s own errors', () => {
    expect(errors(program('v = if(1, 2)')).map(d => d.message)).toEqual(['if needs an odd number of arguments, at least 3 (including otherwise)']);
    // Empty parentheses are the call form too (#363 review).
    expect(errors(program('v = if()')).map(d => d.message)).toEqual(['if needs an odd number of arguments, at least 3 (including otherwise)']);
  });

  it('keeps branch and condition type checks', () => {
    expect(errors(program('v = if 1 then { a: 1 } else 2')).map(d => d.message)).toEqual(['the branches of if must all be records with the same fields, or all numbers']);
    expect(errors(program('v = if { a: 1 } then 1 else 2')).map(d => d.message)).toHaveLength(1);
  });
});
