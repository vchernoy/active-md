/*
 * One newline rule (#361): a statement continues across a newline for as long as the next token can
 * continue it; a newline or `;` ends it only where nothing can follow. An error where a newline was
 * read as a space gets a hint to end the line with ";".
 */
import { describe, expect, it } from 'vitest';
import { createSession, parse, parseExpression, type Program } from '../src/index.js';

const program = (text: string, line?: number) => parse([{ id: 'b', text, ...(line ? { line } : {}) }]);
const get = (p: Program, name: string) => createSession(p).get(name);
const num = (value: number) => ({ kind: 'value', value });
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error');
const hint = (line: number, prev: number) => `(line ${line} was read as a continuation of line ${prev}; end line ${prev} with ";" to start a new statement)`;

describe('newlines: a statement continues as long as it can', () => {
  it('continues after a line that ends with an operator or "=", and before a line that starts with one', () => {
    const cases: [string, number][] = [
      ['x = 1 +\n  2', 3],
      ['x = 1\n  + 2', 3],
      ['x = 10\n  - 2', 8],
      ['x = 2\n  * 3\n  ^ 2', 18],
      ['x = 1 <\n  2', 1],
      ['x = 1\n  == 1\n  and 2 > 1', 1],
      ['x = 0\n  or 1', 1],
      ['x =\n  5', 5],
      ['x\n  = 5', 5],
      ['x = -\n  5', -5],
      ['x = not\n  0', 1],
    ];
    for (const [text, value] of cases) {
      const p = program(text);
      expect(p.diagnostics, text).toEqual([]);
      expect(get(p, 'x'), text).toEqual(num(value));
    }
  });

  it('continues a call whose "(" starts the next line', () => {
    const p = program('fn f(x) x * 2\nx = f\n  (3)\ny = max\n  (1, 4)');
    expect(p.diagnostics).toEqual([]);
    expect([get(p, 'x'), get(p, 'y')]).toEqual([num(6), num(4)]);
    // A number or a closing parenthesis can't be called, so "(" there starts a new statement.
    expect(get(program('y = { a = 2\n  (a + 1) * 2 }'), 'y')).toEqual(num(6));
  });

  it('continues with, input ranges and function headers across lines', () => {
    const p = program('r = { a: 1, b: 2 }\ns = r\n  with { a: 5 }\nt = r with\n  { b: 7 }\ninput n = 2\n  in 0\n  ..10\nfn f\n  (x)\n  x + n\nv = s.a + t.b + f(1)');
    expect(p.diagnostics).toEqual([]);
    expect(get(p, 'v')).toEqual(num(5 + 7 + 3));
    expect(p.inputs[0]?.range).toEqual({ min: 0, max: 10 });
  });

  it('puts a function body on the next line, and a braced body is an ordinary expression', () => {
    const p = program('fn f(x)\n  x + 1\nfn g(x) { x } + 1\nfn h(x) { a: x }.a\nfn k(x)\n  {\n    y = x * 2\n    y + 1\n  }\nv = f(1) * 1000 + g(1) * 100 + h(3) * 10 + k(0)');
    expect(p.diagnostics).toEqual([]);
    expect(get(p, 'v')).toEqual(num(2000 + 200 + 30 + 1));
  });

  it('needs no special case for records, patterns, blocks or parentheses', () => {
    const p = program('r = {\n  a: 1\n    + 2,\n  b\n    : 4\n}\n{ a,\n  b: bb }\n  = r\ny = max(a,\n  bb)\nz = {\n  t = 5\n  t\n  + 1\n}\nw = { q\n  = 3; q }');
    expect(p.diagnostics).toEqual([]);
    expect([get(p, 'a'), get(p, 'bb'), get(p, 'y'), get(p, 'z'), get(p, 'w')]).toEqual([num(3), num(4), num(4), num(6), num(3)]);
  });

  it('reads a record whose first or later field has ":" on the next line (#362 review)', () => {
    for (const text of ['r = { a\n  : 1, b: 2 }', 'r = { a: 1, b\n  : 2 }', 'r = {\n  a\n  : 1,\n  b\n  : 2\n}']) {
      const p = program(`${text}\nv = r.a * 10 + r.b`);
      expect(p.diagnostics, text).toEqual([]);
      expect(get(p, 'v'), text).toEqual(num(12));
    }
    // A block is still a block.
    expect(get(program('v = { a = 1\n  a + 1 }'), 'v')).toEqual(num(2));
  });

  it('still ends a statement where the next line can start one', () => {
    // A name can't continue an expression, so an indented next line is still its own statement.
    const p = program('a = 1\nb = a\n  c = 2');
    expect(p.diagnostics).toEqual([]);
    expect([get(p, 'b'), get(p, 'c')]).toEqual([num(1), num(2)]);
    const q = program('x = { a = 1\n  b = 2\n  a + b }\ny = 1\n{ z } = { z: 3 }');
    expect(q.diagnostics).toEqual([]);
    expect([get(q, 'x'), get(q, 'z')]).toEqual([num(3), num(3)]);
  });

  it('ends a statement at ";" wherever one can end', () => {
    const p = program('y = { a = 2;\n  (a + 1) * 2 }\nfn f(x) x;\nz = f\n  (4); w = 1');
    expect(p.diagnostics).toEqual([]);
    expect([get(p, 'y'), get(p, 'z'), get(p, 'w')]).toEqual([num(6), num(4), num(1)]);
  });
});

describe('newlines: a mistaken continuation is an error with a hint', () => {
  it('a block whose result was read as part of a definition', () => {
    const p = program('b = 1\ny = {\n  a = b\n  (a + 1) * 2\n}');
    expect(errors(p)).toEqual([expect.objectContaining({ message: `a block must end with an expression; "a = …" is a definition ${hint(4, 3)}`, span: expect.objectContaining({ line: 3, column: 3 }) })]);
    // The fix the hint names.
    expect(get(program('b = 1\ny = {\n  a = b;\n  (a + 1) * 2\n}'), 'y')).toEqual(num(4));
  });

  it('a line starting with "-" read as subtraction', () => {
    expect(errors(program('y = { a = 1\n  -a }')).map(d => d.message)).toEqual([`a block must end with an expression; "a = …" is a definition ${hint(2, 1)}`]);
    expect(errors(program('y = { a = 1\n  -a\n  a }')).map(d => d.message)).toEqual([`"a" can't refer to itself ${hint(2, 1)}`]);
  });

  it('a call to a value, found after parsing', () => {
    const p = program('r = 5\nx = r\n  (1)');
    expect(errors(p)).toEqual([expect.objectContaining({ message: `"r" is not a function ${hint(3, 2)}` })]);
  });

  it('a missing body or right side that swallowed the next line', () => {
    expect(errors(program('fn f(x)\nx = 1')).map(d => d.message)).toEqual([`unexpected "=" after the body of f ${hint(2, 1)}`]);
    expect(errors(program('x =\ny = 2')).map(d => d.message)).toEqual([`unexpected "=" after the expression ${hint(2, 1)}`]);
  });

  it('names document lines when the host gives the block line', () => {
    const p = program('b = 1\ny = {\n  a = b\n  (a + 1) * 2\n}', 10);
    expect(errors(p).map(d => d.message)).toEqual([`a block must end with an expression; "a = …" is a definition ${hint(13, 12)}`]);
  });

  it('gives no hint to an error away from the continuation', () => {
    const p = program('x = 1 +\n  2\ny = zz');
    expect(errors(p).map(d => d.message)).toEqual(['unknown name "zz"']);
    expect(get(p, 'x')).toEqual(num(3));
  });

  it('resumes after an error at the next line that ends a statement', () => {
    const p = program('a = 1 + )\nb = 2\nc = b * 2');
    expect(errors(p).map(d => d.message)).toEqual(['unexpected ")"']);
    expect(get(p, 'c')).toEqual(num(4));
    // A failed parse that read the ";" or newline ending its statement still resumes there (#362 review).
    for (const text of ['a = ; b = 2\nc = b * 2', 'a =\nb = 2\nc = 4', 'a = 1 + ; b = 2\nc = b * 2']) {
      const r = program(text);
      expect(errors(r), text).toHaveLength(1);
      expect(get(r, 'c'), text).toEqual(num(4));
    }
    // An unclosed "(" still takes the rest of the block, as before: newlines inside parentheses are spaces.
    expect(errors(program('a = (1 +\nb = 2\nc = 3'))).toHaveLength(1);
  });
});

describe('newlines: compatibility', () => {
  it('turns only former errors into code: a line starting with an operator used to be an error', () => {
    // Before #361 the third line was "a line must start with a name"; now it continues y.
    const p = program('x = 5\ny = 3\n-1');
    expect(p.diagnostics).toEqual([]);
    expect(get(p, 'y')).toEqual(num(2));
  });

  it('leaves bindings as one expression', () => {
    const p = program('a = 1');
    expect(parseExpression(p, '1; 2').diagnostics.map(d => d.message)).toEqual(['unexpected text after the expression']);
    expect(parseExpression(p, 'a +\n 1').diagnostics).toEqual([]);
  });
});
