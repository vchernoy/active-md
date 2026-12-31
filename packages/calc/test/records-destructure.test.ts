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
      [`${P}\n{ x: 2 } = p`, 'expected a name or a pattern { … } after "x:" in the pattern', '2'],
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

describe('destructuring: nested record patterns (#809)', () => {
  const S = 's = { pos: { x: 1, y: 2 }, m: 3 }';

  it('takes nested records apart at the top level and in blocks', () => {
    const p = program(`${S}\n{ pos: { x, y: py }, m } = s\nd = x + py + m\nk = { { pos: { y } } = s; y * 10 }`);
    expect(p.diagnostics).toEqual([]);
    expect([value(p, 'x'), value(p, 'py'), value(p, 'd'), value(p, 'k')]).toEqual([num(1), num(2), num(6), num(20)]);
    // Three levels, with newlines inside the pattern.
    const deep = program('t = { a: { b: { c: 7, k: 1 } } }\n{ a: {\n  b: { c } } } = t\nd = c');
    expect(deep.diagnostics).toEqual([]);
    expect(value(deep, 'd')).toEqual(num(7));
  });

  it('reads only the fields on each name\'s path, so they stay lazy and live', () => {
    const lazy = program('fn mk(a) { { pos: { x: a, y: 1 / 0 } } }\nd = { { pos: { x } } = mk(2); x }\n{ pos: { x: tx } } = mk(3)');
    expect(lazy.diagnostics).toEqual([]);
    expect([value(lazy, 'd'), value(lazy, 'tx')]).toEqual([num(2), num(3)]);
    const p = program('input n = 2 in 0..9\ns = { pos: { x: n, y: 1 } }\n{ pos: { x, y } } = s\nd = x * 10 + y');
    expect(p.diagnostics).toEqual([]);
    expect([...p.definitions.find(d => d.name === 'x')!.deps]).toEqual(['s.pos.x']);
    const s = createSession(p);
    s.set('n', 5);
    expect(s.get('d')).toEqual(num(51));
  });

  it('carries a missing number through a nested field (#547)', () => {
    const p = program('s = { pos: { x: none, y: 1 } }\n{ pos: { x, y } } = s\nd = (x ?? 5) + y');
    expect(errors(p.diagnostics)).toEqual([]);
    expect(value(p, 'd')).toEqual(num(6));
  });

  it('reports a missing or non-record nested field at the field in the pattern', () => {
    const missing = `${S}\n{ pos: { z } } = s`;
    expect(errors(program(missing).diagnostics)).toEqual([expect.objectContaining({ message: '"s.pos" has no field "z"; did you mean "x"? It has x, y', span: span(missing, 'z') })]);
    const number = `${S}\n{ m: { x } } = s`;
    expect(errors(program(number).diagnostics)).toEqual([expect.objectContaining({ message: '"s.m" is a number, not a record, so it has no field "x"', span: span(number, 'm', 1) })]);
    const block = `${S}\nd = { { pos: { z } } = s; z }`;
    expect(errors(program(block).diagnostics)).toEqual([expect.objectContaining({ message: '"s.pos" has no field "z"; did you mean "x"? It has x, y', span: span(block, 'z') })]);
  });

  it('reports a wrong argument at the argument when a function body takes it apart', () => {
    const noField = 'fn f(q) { { pos: { z } } = q; z }\nd = f({ pos: { x: 1 } })';
    expect(errors(program(noField).diagnostics)).toEqual([expect.objectContaining({ message: 'argument 1 of f has a field "pos" that has no field "z"', span: span(noField, '{ pos: { x: 1 } }') })]);
    const number = 'fn f(q) { { pos: { x } } = q; x }\nd = f({ pos: 5 })';
    expect(errors(program(number).diagnostics).map(d => d.message)).toEqual(['argument 1 of f has a field "pos" that is a number, but a record with "x" is needed']);
  });

  it('warns about an unused nested local at its name, and never names the hidden local', () => {
    const text = `${S}\nd = { { pos: { x, y } } = s; x }`;
    expect(warnings(program(text).diagnostics)).toEqual([expect.objectContaining({ message: 'the local "y" is not used by the block\'s result', span: span(text, 'y', 1) })]);
    const hidden = 'd = { { pos: { z } } = { pos: { x: 1 } }; z }';
    const found = errors(program(hidden).diagnostics);
    expect(found.map(d => d.message)).toEqual(['the record has no field "z"; did you mean "x"? It has x']);
    expect(JSON.stringify(found)).not.toContain('pattern');
  });

  it('defines each name once across the whole pattern', () => {
    const text = `${S}\n{ pos: { x }, m: x } = s`;
    expect(errors(program(text).diagnostics)).toEqual([expect.objectContaining({ message: '"x" is already defined on line 2; each name is defined once', span: span(text, 'x', 2) })]);
    const block = `${S}\nd = { { pos: { x, y: x } } = s; x }`;
    expect(errors(program(block).diagnostics).map(d => d.message)).toEqual(['"x" is already defined in this block (line 2)']);
  });

  it('limits nesting and the fields of the whole pattern, and reports malformed nested patterns', () => {
    const nest = (n: number): string => n === 0 ? 'v' : `{ a: ${nest(n - 1)} }`;
    expect(errors(program(`r = 1\n${nest(8)} = r`).diagnostics).map(d => d.message)).not.toContain('a pattern can nest at most 8 levels');
    const deep = `r = 1\n${nest(9)} = r`;
    expect(errors(program(deep).diagnostics)).toEqual([expect.objectContaining({ message: 'a pattern can nest at most 8 levels', span: expect.objectContaining({ line: 2, column: 1 + 5 * 8 }) })]);
    const names = (from: number, n: number) => Array.from({ length: n }, (_, i) => `f${from + i}`).join(', ');
    const fields = `r = 1\n{ ${names(0, 40)}, inner: { ${names(40, 30)} } } = r`;
    expect(errors(program(fields).diagnostics).map(d => d.message)).toEqual(['a pattern can name at most 64 fields']);
    const cases: [string, string, string][] = [
      [`${S}\n{ pos: { } } = s`, 'a pattern names at least one field: { x, y } = record', '{ }'],
      [`${S}\n{ pos: { x y } } = s`, 'expected "," or "}" after a pattern field', 'y }'],
      [`${S}\n{ pos: { x } m } = s`, 'expected "," or "}" after a pattern field', 'm }'],
      [`${S}\n{ pos: 2 } = s`, 'expected a name or a pattern { … } after "pos:" in the pattern', '2 } = s'],
    ];
    for (const [text, message, needle] of cases) {
      const found = errors(program(text).diagnostics);
      expect(found.map(d => d.message), text).toEqual([message]);
      expect(found[0]!.span, text).toMatchObject({ line: 2, column: span(text, needle).column });
    }
    // A malformed nested pattern still defines the names it can read.
    const p = program(`${S}\n{ pos: { x, 1 } } = s\nd = x`);
    expect(errors(p.diagnostics).map(d => d.message)).toEqual(['expected a field name in the pattern']);
    expect(value(p, 'd')).toMatchObject({ kind: 'error' });
  });
});

describe('destructuring: record patterns as function parameters (#809)', () => {
  it('takes an argument apart into names, with renaming, nesting and plain parameters', () => {
    const p = program('fn dist({ x, y }) sqrt(x^2 + y^2)\nfn scale({ pos: { x: px }, k }, s) px * k + s\np = { x: 3, y: 4 }\nd = dist(p)\nk = scale({ pos: { x: 2 }, k: 3 }, 1)\ng = dist({ x: 6, y: 8, label: 1 })');
    expect(p.diagnostics).toEqual([]);
    expect([value(p, 'd'), value(p, 'k'), value(p, 'g')]).toEqual([num(5), num(7), num(10)]);
    // A braced body keeps its own locals after the pattern's names.
    const block = program('fn f({ x }) { t = x * 2; t + 1 }\nd = f({ x: 5 })');
    expect(block.diagnostics).toEqual([]);
    expect(value(block, 'd')).toEqual(num(11));
  });

  it('stays lazy and live, and carries a missing number (#547)', () => {
    const p = program('input n = 2 in 0..9\nfn f({ x, y }) x\nfn g({ x }) x ?? 9\nd = f({ x: n, y: 1 / 0 })\nm = g({ x: none })');
    expect(errors(p.diagnostics)).toEqual([]);
    expect(value(p, 'm')).toEqual(num(9));
    const s = createSession(p);
    expect(s.get('d')).toEqual(num(2));
    s.set('n', 7);
    expect(s.get('d')).toEqual(num(7));
  });

  it('reports a wrong argument at the argument', () => {
    const cases: [string, string, string][] = [
      ['fn dist({ x, y }) sqrt(x^2 + y^2)\nd = dist(42)', 'argument 1 of dist is a number, but a record with "x", "y" is needed', '42'],
      ['fn dist({ x, y }) sqrt(x^2 + y^2)\nd = dist({ x: 1 })', 'argument 1 of dist has no field "y"', '{ x: 1 }'],
      ['fn f({ pos: { x } }) x\nd = f({ pos: 5 })', 'argument 1 of f has a field "pos" that is a number, but a record with "x" is needed', '{ pos: 5 }'],
      ['fn f({ x }) x\nfn g(q) f(q)\nd = g({ y: 1 })', 'argument 1 of g has no field "x"', '{ y: 1 }'],
    ];
    for (const [text, message, needle] of cases) {
      expect(errors(program(text).diagnostics), text).toEqual([expect.objectContaining({ message, span: span(text, needle) })]);
    }
    expect(errors(program('fn f({ x }) x\nd = f()').diagnostics).map(d => d.message)).toEqual(['f takes 1 argument, got 0']);
  });

  it('defines each parameter name once, against plain parameters and body locals', () => {
    const cases: [string, string, number][] = [
      ['fn f({ x }, x) x\nd = 1', 'x', 1],
      ['fn f(x, { x }) x\nd = 1', 'x', 1],
      ['fn f({ x }, { a: x }) x\nd = 1', 'x', 1],
      ['fn f({ x }) { x = 2; x }\nd = 1', 'x', 1],
      ['fn f({ p: { x }, x }) x\nd = 1', 'x', 1],
    ];
    for (const [text, needle, nth] of cases) {
      expect(errors(program(text).diagnostics), text).toEqual([expect.objectContaining({ message: '"x" is already a parameter of f', span: span(text, needle, nth) })]);
    }
  });

  it('warns about an unused pattern name as a parameter, and never names the hidden parameter', () => {
    const text = 'fn f({ x, y }) x\nd = f({ x: 1, y: 2 })';
    expect(warnings(program(text).diagnostics)).toEqual([expect.objectContaining({ message: 'the parameter "y" is not used by f', span: span(text, 'y') })]);
    const all = program('fn f({ x }) 1\nfn g({ z }) z\nd = f({ x: 1 }) + g({ z: 2 })');
    expect(all.diagnostics.map(d => d.message)).toEqual(['the parameter "x" is not used by f']);
    expect(JSON.stringify(program('fn dist({ x }) x\nd = dist(1)').diagnostics)).not.toMatch(/#|param0/);
  });

  it('reports a malformed parameter pattern with its position', () => {
    const cases: [string, string, string][] = [
      ['fn f({ x, 1 }) x', 'expected a field name in the pattern', '1'],
      ['fn f({ }) 1', 'a pattern names at least one field: { x, y } = record', '{ }'],
      ['fn f({ x } y) x', 'expected ")"', 'y'],
      ['fn f(1) 1', 'expected a parameter name or a pattern { … } in "fn f(…)"', '1'],
      ['fn f({ if }) 1', '"if" is a reserved word', 'if'],
      ['fn f({ x: sqrt }) 1', '"sqrt" is a built-in function and can\'t be redefined', 'sqrt'],
    ];
    for (const [text, message, needle] of cases) {
      expect(errors(program(text).diagnostics), text).toEqual([expect.objectContaining({ message, span: span(text, needle) })]);
    }
  });
});

describe('destructuring: record patterns in for (#809)', () => {
  const P = 'pts = [{ x: 1, y: 10 }, { x: -2, y: 20 }, { x: 3, y: 30 }]';
  const items = (text: string, name = 'd') => createSession(program(text)).get(name);
  const arr = (...values: number[]) => ({ kind: 'array', items: values });

  it('takes each element apart, in the body, a filter and a block body', () => {
    expect(items(`${P}\nd = for { x, y } in pts do x * y`)).toEqual(arr(10, -40, 90));
    expect(items(`${P}\nd = for { x, y } in pts if x > 0 then y`)).toEqual(arr(10, 30));
    expect(items(`${P}\nd = for { x, y: v } in pts { t = x + v; if t > 15 then t }`)).toEqual(arr(18, 33));
    expect(items(`${P}\nd = sum(for { x } in pts do x)`)).toEqual(num(2));
    expect(items('qs = [{ p: { x: 1 }, k: 2 }, { p: { x: 3 }, k: 4 }]\nd = for { p: { x }, k } in qs do x * k')).toEqual(arr(2, 12));
    const nested = items(`${P}\nd = for { x } in pts do for { y } in pts do x * y`);
    expect(nested).toMatchObject({ kind: 'array', element: 'array', items: [[10, 20, 30], [-20, -40, -60], [30, 60, 90]] });
    // The 0.23.0 filter reads the names too, with its usual warning.
    const old = `${P}\nd = for { x, y } in pts if x > 0 do y`;
    expect(items(old)).toEqual(arr(10, 30));
    expect(program(old).diagnostics.map(d => d.message)).toEqual(['write "then" here: for { … } in … if condition then value; "if … do" is the older form']);
  });

  it('pairs and numbers elements with zip and enumerate written in Calc', () => {
    const lib = 'fn zip(a, b) for i in range(0, min(len(a), len(b)) - 1) do { left: a[i], right: b[i] }\nfn enumerate(xs) for i in range(0, len(xs) - 1) do { i: i, x: xs[i] }';
    const p = `${lib}\na = [1, 2, 3]\nb = [10, 20, 30, 40]\nd = for { left, right } in zip(a, b) do left * right\nk = for { i, x } in enumerate(a) do i * 100 + x`;
    expect(program(p).diagnostics).toEqual([]);
    expect([items(p), items(p, 'k')]).toEqual([arr(10, 40, 90), arr(1, 102, 203)]);
  });

  it('stays live, works in function bodies, and carries missing numbers (#547)', () => {
    const p = program(`input n = 2 in 1..5\n${P}\nd = sum(for { x, y } in pts do x * n + y)`);
    const s = createSession(p);
    expect(s.get('d')).toEqual(num(64));
    s.set('n', 3);
    expect(s.get('d')).toEqual(num(66));
    expect(items(`${P}\nfn f(ps) for { x } in ps do x * 2\nd = f(pts)`)).toEqual(arr(2, -4, 6));
    expect(items('qs = [{ x: 1, y: none }, { x: 2, y: 5 }]\nd = for { x, y } in qs do x + (y ?? 0)')).toEqual(arr(1, 7));
  });

  it('checks indexes through the pattern as through a field', () => {
    for (const n of [2, 3]) {
      const text = `rows = for k in range(0, ${n}) do { i: k }\nxs = [1, 2, 3]\nd = for { i } in rows do xs[i]\nm = for r in rows do xs[r.i]`;
      const found = program(text).diagnostics.map(d => d.message);
      expect(found.filter(m => m.startsWith('xs[i]')).length, text).toBe(found.filter(m => m.startsWith('xs[r.i]')).length);
      expect(found.length, text).toBe(n === 2 ? 0 : 2);
    }
  });

  it('reports wrong elements at the pattern or the argument, never with the hidden name', () => {
    const missing = `${P}\nd = for { z } in pts do z`;
    expect(errors(program(missing).diagnostics)).toEqual([expect.objectContaining({ message: 'the record has no field "z"; did you mean "x"? It has x, y', span: span(missing, 'z') })]);
    const number = 'd = for { x } in [1, 2] do x';
    expect(errors(program(number).diagnostics)).toEqual([expect.objectContaining({ message: 'this value is a number, not a record, so it has no field "x"', span: span(number, '{ x }') })]);
    const arg = `${P}\nfn f(ps) for { z } in ps do z * 2\nd = f(pts)`;
    expect(errors(program(arg).diagnostics).map(d => d.message)).toEqual(['argument 1 of f is an array of records { x, y }, but an array of records with "z" is needed']);
    for (const text of [missing, number, arg]) expect(JSON.stringify(program(text).diagnostics)).not.toContain('#');
  });

  it('keeps the names inside the loop and warns about an unused one', () => {
    const outside = `${P}\nd = sum(for { x } in pts do x) + x`;
    expect(errors(program(outside).diagnostics).map(d => d.message)).toEqual(['unknown name "x"; "x" is local to the for on line 2']);
    const unused = `${P}\nd = for { x, y } in pts do x`;
    const at = span(unused, 'y } in');
    expect(warnings(program(unused).diagnostics)).toEqual([expect.objectContaining({ message: 'the name "y" in the pattern is not used by the loop', span: { ...at, end: at.start + 1 } })]);
    // Read only in the 0.23.0 filter is still a use.
    expect(program(`${P}\nd = for { x, y } in pts if x > 0 do y`).diagnostics.map(d => d.message)).not.toContain('the name "x" in the pattern is not used by the loop');
  });

  it('reports malformed for patterns with their position', () => {
    const cases: [string, string, string][] = [
      [`${P}\nd = for { x, 1 } in pts do x`, 'expected a field name in the pattern', '1 }'],
      [`${P}\nd = for { x } pts do x`, 'expected "in" after "for { … }": for { … } in array do expression', 'pts do'],
      [`${P}\nd = for { x } in pts x`, 'expected "do": for { … } in array do expression, or for { … } in array { … }', 'x', ],
      [`${P}\nd = for 1 in pts do 1`, 'expected a name or a pattern { … } after "for": for x in array do expression', '1 in'],
      [`${P}\nd = for { x, x } in pts do x`, '"x" is already defined in this block (line 2)', 'x }'],
    ];
    for (const [text, message, needle] of cases) {
      const found = errors(program(text).diagnostics);
      expect(found.map(d => d.message), text).toEqual([message]);
    }
  });
});

describe('destructuring: record patterns in fold and scan (#809)', () => {
  const P = 'pts = [{ x: 1, y: 10 }, { x: -2, y: 20 }, { x: 3, y: 30 }]';
  const get = (text: string, name: string) => createSession(program(text)).get(name);

  it('takes the element, the state, or both apart', () => {
    expect(get(`${P}\nd = fold s = 0 for { x, y } in pts do s + x * y`, 'd')).toEqual(num(60));
    const both = `${P}\nd = fold { bal, n } = { bal: 0, n: 0 } for { x } in pts do { bal: bal + x, n: n + 1 }`;
    expect(program(both).diagnostics).toEqual([]);
    expect([get(both, 'd.bal'), get(both, 'd.n')]).toEqual([num(2), num(3)]);
    expect(get(`${P}\nd = scan { bal, n } = { bal: 0, n: 0 } for p in pts do { bal: bal + p.y, n: n + 1 }`, 'd'))
      .toEqual({ kind: 'array', element: 'record', items: [{ bal: 10, n: 1 }, { bal: 30, n: 2 }, { bal: 60, n: 3 }] });
    expect(get(`${P}\nd = fold { t } = { t: 0 } for { x, y } in pts do if x > 0 then { t: t + y } else { t: t }`, 'd.t')).toEqual(num(40));
  });

  it('stays live', () => {
    const s = createSession(program(`input k = 1 in 0..5\n${P}\nd = fold s = 0 for { x, y } in pts do s + x * k + y`));
    expect(s.get('d')).toEqual(num(62));
    s.set('k', 2);
    expect(s.get('d')).toEqual(num(64));
  });

  it('keeps the state and the element apart', () => {
    const cases: [string, string, number][] = [
      ['d = fold { x } = { x: 0 } for { x } in pts do { x: x }', 'x', 2],
      ['d = fold { a: x } = { a: 0 } for { y: x } in pts do { a: x }', 'x', 1],
      ['d = fold x = 0 for { x } in pts do x', 'x', 1],
      ['d = fold { x } = { x: 0 } for x in pts do { x: x }', 'x', 2],
    ];
    for (const [line, needle, nth] of cases) {
      const text = `${P}\n${line}`;
      const shown = line.startsWith('d = fold x') ? 'x' : '{ … }';
      expect(errors(program(text).diagnostics), text).toEqual([expect.objectContaining({ message: `the state and the element need different names; "x" is in both: fold ${shown} = initial for x in array do step`, span: span(text, needle, nth + 3) })]);
    }
    // Two plain names keep the 0.27.0 message.
    expect(errors(program(`${P}\nd = fold x = 0 for x in pts do x`).diagnostics).map(d => d.message)).toEqual(['the state and the element need different names: fold x = initial for x in array do step']);
  });

  it('reports wrong states and elements at the pattern, and unused names as the loop\'s', () => {
    const number = `${P}\nd = fold { bal } = 0 for p in pts do bal`;
    expect(errors(program(number).diagnostics)).toEqual([expect.objectContaining({ message: 'this value is a number, not a record, so it has no field "bal"', span: span(number, '{ bal }') })]);
    const missing = `${P}\nd = fold { bal } = { bal: 0 } for { z } in pts do { bal: bal + z }`;
    expect(errors(program(missing).diagnostics)).toEqual([expect.objectContaining({ message: 'the record has no field "z"; did you mean "x"? It has x, y', span: span(missing, 'z') })]);
    const unused = `${P}\nd = fold { bal, n } = { bal: 0, n: 0 } for { x } in pts do { bal: bal + x, n: 0 }`;
    expect(warnings(program(unused).diagnostics).map(d => d.message)).toEqual(['the name "n" in the pattern is not used by the loop']);
    for (const text of [number, missing, unused]) expect(JSON.stringify(program(text).diagnostics)).not.toContain('#');
    expect(errors(program(`${P}\nd = fold { bal } = { bal: 0 } for 1 in pts do { bal: bal }`).diagnostics).map(d => d.message))
      .toEqual(['expected a name or a pattern { … } after "for": fold { … } = initial for x in array do step']);
  });

  it('leaves fold and scan usable as names', () => {
    expect(value(program('fold = 3\nd = fold + 1'), 'd')).toEqual(num(4));
    expect(value(program('scan = { a: 1 }\nd = scan.a'), 'd')).toEqual(num(1));
  });
});

describe('unused names of a loop pattern over record elements (#843)', () => {
  const src = 'fn enumerate(xs) for i in range(0, len(xs) - 1) do { i: i, x: xs[i] }\npts = [{ x: 1, y: 2 }]';
  it('warns "in the pattern is not used by the loop" when the element is a record', () => {
    const text = `${src}\nh = for { i, x } in enumerate(pts) do i`;
    expect(warnings(program(text).diagnostics)).toEqual([expect.objectContaining({ message: 'the name "x" in the pattern is not used by the loop', span: { ...span(text, '{ i, x }'), start: text.indexOf('{ i, x }') + 5, end: text.indexOf('{ i, x }') + 6, column: 14 } })]);
  });
  it('words it the same for a number element', () => {
    const text = 'h = for { i, x } in [{ i: 1, x: 2 }] do i';
    expect(warnings(program(text).diagnostics)).toEqual([expect.objectContaining({ message: 'the name "x" in the pattern is not used by the loop' })]);
  });
});
