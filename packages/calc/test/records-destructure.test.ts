/*
 * Destructuring a record into names (#357, docs/CALC-RECORDS.md "Destructuring"): `{ x, y } = p`
 * defines `x = p.x` and `y = p.y`, at the top level and in blocks, with renaming and partial
 * patterns. Spans are asserted exactly.
 */
import { describe, expect, it } from 'vitest';
import { createSession, evaluate, parse, parseExpression, type Diagnostic, type Program } from '../src/index.js';

const program = (text: string) => parse([{ id: 'r', text }]);
const errors = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(d => d.severity === 'error');
const warnings = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(d => d.severity === 'warning');
const value = (p: Program, name: string) => evaluate(p).get(name);
const num = (v: number) => ({ kind: 'value', value: v });
/** The span of the nth occurrence of `needle` in `text` (one line). */
function span(text: string, needle: string, nth = 0) {
  let i = -1;
  for (let k = 0; k <= nth; k++) {
    i = text.indexOf(needle, i + 1);
    if (i < 0) throw new Error(`test bug: "${needle}" #${nth} not in ${JSON.stringify(text)}`);
  }
  const lineStart = text.lastIndexOf('\n', i - 1) + 1;
  return { block: 'r', start: i, end: i + needle.length, line: text.slice(0, i).split('\n').length, column: i - lineStart + 1 };
}

const P = 'p = { x: 3, y: 4 }';

describe('destructuring: the top level', () => {
  it('defines one name per field, read from the record', () => {
    const p = program(`${P}\n{ x, y } = p\nd = sqrt(x^2 + y^2)`);
    expect(p.diagnostics).toEqual([]);
    expect([value(p, 'x'), value(p, 'y'), value(p, 'd')]).toEqual([num(3), num(4), num(5)]);
    expect(p.names.get('x')).toMatchObject({ kind: 'value' });
  });

  it('renames, takes part of the record, and allows newlines in the pattern', () => {
    const p = program(`${P}\n{ x: px, y: py } = p\n{ x } = p\n{ y,\n  x: qx } = p\nd = px + py + x + y + qx`);
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'd')).toEqual(num(3 + 4 + 3 + 4 + 3));
    // One field can go into two names.
    expect(value(program(`${P}\n{ x: a, x: b } = p\nd = a * b`), 'd')).toEqual(num(9));
  });

  it('reads from any record expression: a field chain, a call, a derive, an if', () => {
    const fns = 'fn pt(a) { { x: a, y: a + 1 } }';
    const p = program(`${fns}\ns = { pos: { x: 1, y: 2 }, m: 3 }\n{ x, y } = s.pos\n{ m, pos } = s\n{ x: cx, y: cy } = pt(5)\n{ x: dx } = s.pos with { x: 9 }\n{ y: iy } = if(cx > 1, s.pos, { x: 0, y: 0 })\nd = x + y + m + pos.x + cx + cy + dx + iy`);
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'd')).toEqual(num(1 + 2 + 3 + 1 + 5 + 6 + 9 + 2));
  });

  it('stays live: a destructured name follows the inputs its record reads', () => {
    const p = program('input n = 2 in 0..9\np = { x: n, y: 1 }\n{ x, y } = p\nd = x * 10 + y');
    expect(p.diagnostics).toEqual([]);
    // Each name depends on its own field only.
    expect([...p.definitions.find(d => d.name === 'x')!.deps]).toEqual(['p.x']);
    expect(p.definitions.find(d => d.name === 'y')!.deps.size).toBe(0); // a constant field
    const s = createSession(p);
    expect(s.get('d')).toEqual(num(21));
    s.set('n', 7);
    expect(s.get('d')).toEqual(num(71));
  });

  it('is visible to bindings', () => {
    const p = program(`${P}\n{ x, y } = p`);
    const r = parseExpression(p, 'x + y');
    expect(r.diagnostics).toEqual([]);
    expect(r.expr && evaluate(p).get('x')).toEqual(num(3));
    const block = parseExpression(p, '{ { x: a } = p; a * 2 }');
    expect(block.diagnostics).toEqual([]);
  });
});

describe('destructuring: blocks and functions', () => {
  it('defines locals in a block', () => {
    const p = program(`${P}\nd = { { x, y } = p; sqrt(x^2 + y^2) }\nw = { { x: a } = p\n  { y } = p\n  a * y }`);
    expect(p.diagnostics).toEqual([]);
    expect([value(p, 'd'), value(p, 'w')]).toEqual([num(5), num(12)]);
  });

  it('reads a source that is not a name through one hidden local', () => {
    const p = program(`fn pt(a) { { x: a, y: 2 } }\n${P}\nd = { { x, y } = pt(5); x * y }\nw = { { x, y } = p with { x: 10 }; x + y }`);
    expect(p.diagnostics).toEqual([]);
    expect([value(p, 'd'), value(p, 'w')]).toEqual([num(10), num(14)]);
  });

  it('works in function bodies, on a record parameter', () => {
    const p = program('fn norm(q) { { x, y } = q; sqrt(x^2 + y^2) }\nd = norm({ x: 6, y: 8 })');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'd')).toEqual(num(10));
    // The parameter needs the destructured fields, as with q.x.
    expect(errors(program('fn f(q) { { z } = q; z }\nd = f({ x: 1 })').diagnostics).map(d => d.message)).toEqual(['argument 1 of f has no field "z"']);
    expect(errors(program('fn f(q) { { x } = q; x }\nd = f(5)').diagnostics).map(d => d.message)).toEqual(['argument 1 of f is a number, but a record with "x" is needed']);
  });

  it('warns about an unused destructured local, at its name in the pattern', () => {
    const text = `${P}\nd = { { x, y } = p; x }`;
    expect(warnings(program(text).diagnostics)).toEqual([expect.objectContaining({ message: 'the local "y" is not used by the block\'s result', span: span(text, 'y', 1) })]);
  });

  it('is a definition, so a block still needs a result', () => {
    const text = `${P}\nd = { { x } = p }`;
    expect(errors(program(text).diagnostics).map(d => d.message)).toEqual(['a block must end with an expression; "x = …" is a definition']);
  });
});

describe('destructuring: errors and positions', () => {
  it('reports a missing field at the field in the pattern, with the record name', () => {
    const text = `${P}\n{ x, z } = p\nd = x`;
    const p = program(text);
    expect(errors(p.diagnostics)).toEqual([expect.objectContaining({ message: '"p" has no field "z"; did you mean "x"? It has x, y', span: span(text, 'z') })]);
    expect(value(p, 'd')).toEqual(num(3));
  });

  it('never shows the hidden local in a message', () => {
    const block = `${P}\nd = { { z } = p with { x: 1 }; z }`;
    expect(errors(program(block).diagnostics)).toEqual([expect.objectContaining({ message: 'the record has no field "z"; did you mean "x"? It has x, y', span: span(block, 'z') })]);
    const top = `${P}\n{ z } = p with { x: 1 }`;
    expect(errors(program(top).diagnostics).map(d => d.message)).toEqual(['the record has no field "z"; did you mean "x"? It has x, y']);
    const number = 'd = { { x } = 5; x }';
    expect(errors(program(number).diagnostics)).toEqual([expect.objectContaining({ message: 'this value is a number, not a record, so it has no field "x"', span: span(number, '5') })]);
  });

  it('reports a number on the right once, and its names depend on the error', () => {
    const text = 'p = 5\n{ x, y } = p\nd = x + y';
    const p = program(text);
    expect(errors(p.diagnostics)).toEqual([
      expect.objectContaining({ message: '"p" is a number, not a record, so it has no field "x"', span: span(text, 'p', 1) }),
      expect.objectContaining({ message: '"p" is a number, not a record, so it has no field "y"', span: span(text, 'p', 1) }),
    ]);
    expect(value(p, 'd')).toMatchObject({ kind: 'error', message: expect.stringContaining('depends on an error in') });
  });

  it('reports an error in the shared source once, not once per name', () => {
    const text = '{ x, y } = qq\nd = x + y';
    expect(errors(program(text).diagnostics)).toEqual([expect.objectContaining({ message: 'unknown name "qq"', span: span(text, 'qq') })]);
  });

  it('follows the rules of ordinary definitions', () => {
    const cases: [string, string, string, number][] = [
      [`${P}\n{ x, x } = p`, '"x" is already defined on line 2; each name is defined once', 'x', 2],
      [`${P}\nx = 1\n{ x } = p`, '"x" is already defined on line 2; each name is defined once', 'x', 2],
      [`d = x\n${P}\n{ x } = p`, '"x" is used before it is defined (line 3)', 'x', 0],
      [`${P}\n{ if } = p`, '"if" is a reserved word', 'if', 0],
      [`${P}\n{ x: sqrt } = p`, '"sqrt" is a built-in function and can\'t be redefined', 'sqrt', 0],
      [`${P}\n{ x: in } = p`, '"in" is a reserved word', 'in', 0],
      [`${P}\nd = { { x, x } = p; x }`, '"x" is already defined in this block (line 2)', 'x', 2],
    ];
    for (const [text, message, needle, nth] of cases) {
      expect(errors(program(text).diagnostics), text).toEqual([expect.objectContaining({ message, span: span(text, needle, nth) })]);
    }
  });

  it('reports a malformed pattern with its position, and still defines the names it can read', () => {
    const cases: [string, string, string, number?][] = [
      [`${P}\n{ } = p`, 'a pattern names at least one field: { x, y } = record', '{ }'],
      [`${P}\n{ x y } = p`, 'expected "," or "}" after a pattern field', 'y }'],
      [`${P}\n{ x; y } = p`, 'pattern fields are separated by ","', ';'],
      [`${P}\n{ x, 1 } = p`, 'expected a field name in the pattern', '1'],
      [`${P}\n{ x: 2 } = p`, 'expected a name after "x:" in the pattern', '2'],
      [`${P}\n{ x } =`, 'the expression is incomplete', ''],
      [`${P}\n{ x } = p p`, 'unexpected "p" after the expression', 'p', 2],
    ];
    for (const [text, message, needle, nth] of cases) {
      const found = errors(program(text).diagnostics);
      expect(found.map(d => d.message), text).toEqual([message]);
      if (needle) expect(found[0]!.span, text).toMatchObject({ line: 2, column: span(text, needle, nth ?? 0).column });
    }
    // The names of a malformed pattern exist, as errors: their uses add no "unknown name".
    const p = program(`${P}\n{ x, 1 } = p\nd = x`);
    expect(errors(p.diagnostics).map(d => d.message)).toEqual(['expected a field name in the pattern']);
    expect(value(p, 'd')).toMatchObject({ kind: 'error' });
  });

  it('leaves non-patterns as they were', () => {
    // A braced line with no "=" is not a statement; a block result is unchanged.
    expect(errors(program(`${P}\n{ x, y }`).diagnostics).map(d => d.message)).toEqual(['a line must start with a name, "input" or "fn"']);
    expect(value(program('d = { { 1 + 2 } }'), 'd')).toEqual(num(3));
    expect(value(program('d = { a = 2; { a * 3 } }'), 'd')).toEqual(num(6));
    expect(value(program(`${P}\nd = { { x: 1, y: 2 } == p }`), 'd')).toEqual(num(0));
  });
});
