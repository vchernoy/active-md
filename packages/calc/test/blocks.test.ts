/*
 * Behaviour tests for Calc blocks (#217, docs/CALC-BLOCKS.md), numbers only, written before the
 * implementation.
 *
 * Wording-sensitive assertions: diagnostic messages are matched loosely with regexes on key words
 * only (`used before`, `already defined`, `must end with an expression`, `empty record`, `record`,
 * `unknown name`, `local`, `can't refer to itself`, `missing`, `unexpected`, `unused`/`not used`,
 * `constant`/`depend`, `division by zero`). The spec fixes the meaning and the position, not the text.
 * Source spans (offsets, line, column) are asserted exactly where the spec names the position.
 */
import { describe, expect, it } from 'vitest';
import { createSession, evaluate, evaluateExpr, parse, parseExpression, type Diagnostic, type Program } from '../src/index.js';

const program = (text: string) => parse([{ id: 'blk', text }]);
const errors = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(d => d.severity === 'error');
const warnings = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(d => d.severity === 'warning');
const value = (p: Program, name: string) => evaluate(p).get(name);

/** Offset of the `nth` (0-based) occurrence of `needle` in `text`. */
function at(text: string, needle: string, nth = 0): number {
  let i = -1;
  for (let k = 0; k <= nth; k++) {
    i = text.indexOf(needle, i + 1);
    if (i < 0) throw new Error(`test bug: "${needle}" #${nth} not in ${JSON.stringify(text)}`);
  }
  return i;
}
/** Expected span fields (block, start, line, column) for an offset. */
function pos(text: string, offset: number) {
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  return { block: 'blk', start: offset, line, column: offset - before.lastIndexOf('\n') };
}
/** Expected span of `needle` (start, end, line, column). */
const spanOf = (text: string, needle: string, nth = 0) => ({ ...pos(text, at(text, needle, nth)), end: at(text, needle, nth) + needle.length });

/** Parse `text`, require no diagnostics at all, and return the value of `name`. */
function clean(text: string, name: string) {
  const p = program(text);
  expect(p.diagnostics).toEqual([]);
  return value(p, name);
}

describe('blocks as expressions', () => {
  it.each([
    ['x = { y = 2; 5 * y } * 10 + 13', 'x', 113],
    ['z = { y = 2; y^2 } + { 1 }', 'z', 5],
    ['a = { x = 3; x + 1 }', 'a', 4],
    ['a = { 1 }', 'a', 1],
    ['a = { y = 2; 5 * y; }', 'a', 10],
    ['a = { y = 2;; 5 * y ;; }', 'a', 10],
    ['a = {\n  y = 2\n  5 * y\n}', 'a', 10],
    ['a = {\n\n  y = 2;\n\n  z = y + 1; 5 * z\n\n}', 'a', 15],
    ['a = { ; y = 2; y }', 'a', 2],
  ])('%s', (text, name, expected) => {
    expect(clean(text, name)).toEqual({ kind: 'value', value: expected });
  });

  it('gives the same result for the one-line and multiline forms of the tax example', () => {
    const multi = [
      'input income = 85000 in 0..1000000',
      '',
      'tax = {',
      '  taxable = max(0, income - 14600)',
      '  low = min(taxable, 11600)',
      '  middle = min(max(taxable - 11600, 0), 47150 - 11600)',
      '  high = max(taxable - 47150, 0)',
      '  low * 0.10 + middle * 0.12 + high * 0.22',
      '}',
    ].join('\n');
    const oneLine = 'input income = 85000 in 0..1000000; tax = { taxable = max(0, income - 14600); low = min(taxable, 11600); '
      + 'middle = min(max(taxable - 11600, 0), 47150 - 11600); high = max(taxable - 47150, 0); low * 0.10 + middle * 0.12 + high * 0.22 }';
    for (const text of [multi, oneLine]) {
      const p = program(text);
      expect(p.diagnostics).toEqual([]);
      expect(p.definitions.map(d => d.name)).toEqual(['income', 'tax']);
      const r = value(p, 'tax');
      expect(r?.kind).toBe('value');
      expect(r?.kind === 'value' && r.value).toBeCloseTo(10541, 6);
    }
  });

  it('continues an expression across newlines inside parentheses within a block', () => {
    expect(clean('a = {\n  y = (1 +\n    2)\n  y * (2\n  + 0)\n}', 'a')).toEqual({ kind: 'value', value: 6 });
  });

  it('lets the innermost open bracket decide: newlines separate inside a block inside parentheses', () => {
    expect(clean('a = (1 + {\n  y = 2\n  y * 3\n})', 'a')).toEqual({ kind: 'value', value: 7 });
    expect(clean('a = max(0, { y = 2\n y * 3 }, (1 +\n 1))', 'a')).toEqual({ kind: 'value', value: 6 });
  });

  it('rejects `;` inside parentheses inside a block at the semicolon', () => {
    const text = 'a = { y = (1; 2); y }';
    const p = program(text);
    expect(errors(p.diagnostics)).toHaveLength(1);
    expect(errors(p.diagnostics)[0]?.span).toMatchObject({ ...pos(text, at(text, ';')), end: at(text, ';') + 1 });
    expect(p.names.has('a')).toBe(true);
    expect(p.broken.has('a')).toBe(true);
  });

  it('nests blocks at several depths', () => {
    expect(clean('a = { { { { 10 } } } }', 'a')).toEqual({ kind: 'value', value: 10 });
    expect(clean('a = { p = 1; { q = p + 1; { r = q + 1; p + q + r } } }', 'a')).toEqual({ kind: 'value', value: 6 });
    expect(clean('area = {\n  w = 3\n  h = { pad = 1; w + pad }     // inner block reads w\n  w * h\n}', 'area'))
      .toEqual({ kind: 'value', value: 12 });
  });

  it('evaluates sibling blocks independently, each with its own locals of the same name', () => {
    const p = program('a = { t = 2; t * 3 } + { t = 5; t }\nb = { t = 1; t } * { t = 4; t }');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'a')).toEqual({ kind: 'value', value: 11 });
    expect(value(p, 'b')).toEqual({ kind: 'value', value: 4 });
  });

  it('uses blocks as operands and function arguments', () => {
    expect(clean('a = -{ y = 2; y } + 2 ^ { e = 3; e }', 'a')).toEqual({ kind: 'value', value: 6 });
    expect(clean('a = max({ p = 1; p }, { q = 2; q * 3 }, 4)', 'a')).toEqual({ kind: 'value', value: 6 });
    expect(clean('a = { y = 2; y } > 1 and { z = 0; z } == 0', 'a')).toEqual({ kind: 'value', value: 1 });
  });

  it('treats `{ x }` and `{ { x } }` as `x`', () => {
    const p = program('input x = 4 in 0..10\na = { x }\nb = { { x } }\nc = x');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    for (const name of ['a', 'b', 'c']) expect(s.get(name)).toEqual({ kind: 'value', value: 4 });
    expect(p.definitions.find(d => d.name === 'a')?.deps).toEqual(new Set(['x']));
    expect(p.definitions.find(d => d.name === 'b')?.deps).toEqual(new Set(['x']));
    s.set('x', 9);
    for (const name of ['a', 'b', 'c']) expect(s.get(name)).toEqual({ kind: 'value', value: 9 });
  });

  it('evaluates only the chosen `if` branch block', () => {
    const text = 'input c = 1 in 0..1\nfee = if(c, { base = 300; base * 1.2 }, { z = 1 / 0; z + 1 })';
    const p = program(text);
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('fee')).toMatchObject({ kind: 'value' });
    expect((s.get('fee') as { value: number }).value).toBeCloseTo(360, 9);
    expect(s.set('c', 0)).toBeUndefined();
    expect(s.get('fee')).toMatchObject({ kind: 'error', message: expect.stringMatching(/division by zero/) });
    expect(s.get('fee')).toMatchObject({ span: pos(text, at(text, '1 / 0')) });
  });

  it('keeps a document-wide block result usable by later definitions', () => {
    expect(clean('total = 20000\nfee = if(total > 10000, 0, { base = 300; base * 1.2 })\nafter = fee + 1', 'after'))
      .toEqual({ kind: 'value', value: 1 });
  });
});

describe('block scope rules', () => {
  it('reads enclosing block locals and earlier document names', () => {
    expect(clean('k = 7\na = { y = k + 1; { z = y * 2; z + k } }', 'a')).toEqual({ kind: 'value', value: 23 });
  });

  it('does not leak locals: a later use is an unknown name at that use, with a hint about the block', () => {
    const text = 'a = { t = 2; t * 3 }\nb = t';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/unknown name/);
    expect(errs[0]?.message).toMatch(/local/); // the hint: `t` is local to the block at line 1
    expect(errs[0]?.span).toMatchObject(spanOf(text, 't', 2));
    expect(p.broken.has('b')).toBe(true);
    expect(value(p, 'a')).toEqual({ kind: 'value', value: 6 });
    expect(p.names.has('t')).toBe(false);
  });

  it('requires a block to end with an expression', () => {
    const text = 'a = { t = 2 }';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/must end with an expression/);
    expect(errs[0]?.span).toMatchObject(pos(text, at(text, 't = 2')));
    expect(errs[0]!.span.end).toBeGreaterThan(errs[0]!.span.start);
    expect(errs[0]!.span.end).toBeLessThanOrEqual(at(text, '}'));
    expect(p.broken.has('a')).toBe(true);
  });

  it('requires an expression after the last local in a multiline block too', () => {
    const text = 'a = {\n  t = 2\n  u = t + 1\n}';
    const p = program(text);
    expect(errors(p.diagnostics)).toHaveLength(1);
    expect(errors(p.diagnostics)[0]?.message).toMatch(/must end with an expression/);
    expect(errors(p.diagnostics)[0]?.span).toMatchObject(pos(text, at(text, 'u = t + 1')));
  });

  it('rejects `{}` as an empty record at the braces', () => {
    const text = 'a = {}';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/empty record/);
    expect(errs[0]?.span).toMatchObject(spanOf(text, '{}'));
    expect(p.broken.has('a')).toBe(true);
  });

  it('rejects `{ }` with inner whitespace as an empty record too', () => {
    const text = 'a = 1 + {  }';
    const p = program(text);
    expect(errors(p.diagnostics)).toHaveLength(1);
    expect(errors(p.diagnostics)[0]?.message).toMatch(/empty record/);
    expect(errors(p.diagnostics)[0]?.span).toMatchObject({ ...pos(text, at(text, '{')), end: text.length });
  });

  it('rejects a record `{ name: value }` for now, with a positioned error that mentions records', () => {
    const text = 'a = { x: 3 }';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/record/i);
    expect(errs[0]?.span).toMatchObject({ block: 'blk', line: 1 });
    // At the opening brace, the field name or the colon: the spec does not fix which.
    expect(errs[0]!.span.start).toBeGreaterThanOrEqual(at(text, '{'));
    expect(errs[0]!.span.start).toBeLessThanOrEqual(at(text, ':'));
    expect(p.broken.has('a')).toBe(true);
  });

  it('rejects a block returning a record `{ { x: 3 } }` for now', () => {
    const text = 'x = 1\na = { { x: 3 } }';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/record/i);
    expect(errs[0]!.span.start).toBeGreaterThanOrEqual(at(text, '{', 1));
    expect(errs[0]!.span.start).toBeLessThanOrEqual(at(text, ':'));
  });

  it('rejects a duplicate local at the second definition', () => {
    const text = 'a = { t = 1; t = 2; t }';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/already defined/);
    expect(errs[0]?.span).toMatchObject(spanOf(text, 't', 1));
    expect(p.broken.has('a')).toBe(true);
  });

  it('reports the line of the first local in a multiline duplicate', () => {
    const text = 'a = {\n  t = 1\n  t = 2\n  t\n}';
    const p = program(text);
    expect(errors(p.diagnostics)).toHaveLength(1);
    expect(errors(p.diagnostics)[0]?.message).toMatch(/already defined/);
    expect(errors(p.diagnostics)[0]?.message).toMatch(/2/); // "line 2" of the first `t`
    expect(errors(p.diagnostics)[0]?.span).toMatchObject(spanOf(text, 't', 1));
  });

  it('allows the same local name in nested blocks (shadowing an enclosing local)', () => {
    expect(clean('a = { t = 1; { t = 2; t * 10 } + t }', 'a')).toEqual({ kind: 'value', value: 21 });
  });

  it('rejects a use before a local definition even when an outer name exists', () => {
    const text = 't = 1\na = { u = t; t = 2; u }';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/used before/);
    expect(errs[0]?.span).toMatchObject(spanOf(text, 't', 1));
    expect(p.broken.has('a')).toBe(true);
    expect(value(p, 't')).toEqual({ kind: 'value', value: 1 });
  });

  it('rejects a use before a local definition in a nested block that reads the enclosing scope', () => {
    const text = 't = 1\na = { u = { v = t; v }; t = 2; u + t }';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/used before/);
    expect(errs[0]?.span).toMatchObject(spanOf(text, 't', 1));
  });

  it('rejects a local that refers to itself', () => {
    const text = 'a = { t = t + 1; t }';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/can't refer to itself/);
    expect(errs[0]?.span).toMatchObject({ ...pos(text, at(text, 't + 1')), end: at(text, 't + 1') + 1 });
    expect(p.broken.has('a')).toBe(true);
  });

  it('rejects a local that refers to itself even when an outer name of that name exists', () => {
    const text = 't = 1\na = { t = t + 1; t }';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/can't refer to itself/);
    expect(errs[0]?.span).toMatchObject({ ...pos(text, at(text, 't + 1')), end: at(text, 't + 1') + 1 });
  });

  it('reports a missing `}` at the end of the expression', () => {
    const text = 'a = { t = 2; t * 3';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/missing/);
    expect(errs[0]?.message).toMatch(/}/);
    expect(errs[0]?.span).toMatchObject(pos(text, text.length));
    expect(p.broken.has('a')).toBe(true);
  });

  it('reports an extra `}` at that brace', () => {
    const text = 'a = { t = 2; t } }';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/unexpected/);
    expect(errs[0]?.message).toMatch(/}/);
    expect(errs[0]?.span).toMatchObject(spanOf(text, '}', 1));
  });

  it('reports a stray `}` at the top level and keeps later statements', () => {
    const text = 'a = 1 }\nb = 2';
    const p = program(text);
    expect(errors(p.diagnostics)).toHaveLength(1);
    expect(errors(p.diagnostics)[0]?.message).toMatch(/unexpected/);
    expect(errors(p.diagnostics)[0]?.span).toMatchObject(spanOf(text, '}'));
    expect(value(p, 'b')).toEqual({ kind: 'value', value: 2 });
  });

  it('rejects `input` inside a block as a syntax error at `input`', () => {
    const text = 'a = { input z = 1; z }';
    const p = program(text);
    expect(errors(p.diagnostics).length).toBeGreaterThanOrEqual(1);
    // A syntax error at `input` (or at the token right after it): the spec does not fix which.
    expect(errors(p.diagnostics)[0]?.span).toMatchObject({ block: 'blk', line: 1 });
    expect(errors(p.diagnostics)[0]!.span.start).toBeGreaterThanOrEqual(at(text, 'input'));
    expect(errors(p.diagnostics)[0]!.span.start).toBeLessThanOrEqual(at(text, 'z'));
    expect(p.inputs).toHaveLength(0);
    expect(p.names.has('z')).toBe(false);
    expect(p.broken.has('a')).toBe(true);
  });

  it.each(['if', 'and', 'or', 'not'])('keeps reserved words reserved for locals: %s', word => {
    const text = `a = { ${word} = 1; 2 }`;
    const p = program(text);
    expect(errors(p.diagnostics).length).toBeGreaterThanOrEqual(1);
    // At the reserved word, or at the `=` after it when the word is read as an operator.
    expect([at(text, word), at(text, '=', 1)]).toContain(errors(p.diagnostics)[0]?.span.start);
    expect(p.broken.has('a')).toBe(true);
  });

  it('keeps a broken block local to its definition and later statements working', () => {
    const p = program('a = { t = 1; t = 2; t }\nb = 5\nc = b + 1');
    expect(errors(p.diagnostics)).toHaveLength(1);
    expect(value(p, 'c')).toEqual({ kind: 'value', value: 6 });
  });
});

describe('D3: shadowing outer names', () => {
  it('lets a local shadow an input with no diagnostic and no dependency on it', () => {
    const p = program('input rate = 1 in 0..10\na = { rate = 2; rate * 3 }');
    expect(p.diagnostics).toEqual([]);
    expect(p.definitions.find(d => d.name === 'a')?.deps).toEqual(new Set());
    const s = createSession(p);
    expect(s.get('a')).toEqual({ kind: 'value', value: 6 });
    expect(s.set('rate', 9)).toBeUndefined();
    expect(s.get('a')).toEqual({ kind: 'value', value: 6 });
  });

  it('lets a local shadow a document definition with no diagnostic', () => {
    const p = program('rate = 0.5\na = { rate = 2; rate * 3 }\nb = rate');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'a')).toEqual({ kind: 'value', value: 6 });
    expect(value(p, 'b')).toEqual({ kind: 'value', value: 0.5 });
  });

  it('reads the outer name after the block ends', () => {
    const p = program('input t = 1 in 0..10\na = { t = 5; t } + t');
    expect(p.diagnostics).toEqual([]);
    expect(p.definitions.find(d => d.name === 'a')?.deps).toEqual(new Set(['t']));
    const s = createSession(p);
    expect(s.get('a')).toEqual({ kind: 'value', value: 6 });
    s.set('t', 3);
    expect(s.get('a')).toEqual({ kind: 'value', value: 8 });
  });
});

describe('D2: lazy locals', () => {
  it('does not evaluate a local the result does not need, and warns about it', () => {
    const text = 'a = { bad = 1 / 0; 5 }';
    const p = program(text);
    expect(errors(p.diagnostics)).toEqual([]);
    const warns = warnings(p.diagnostics);
    expect(warns).toHaveLength(1);
    expect(warns[0]?.message).toMatch(/unused|not used/);
    expect(warns[0]?.span).toMatchObject(pos(text, at(text, 'bad')));
    expect(p.broken.has('a')).toBe(false);
    expect(value(p, 'a')).toEqual({ kind: 'value', value: 5 });
    expect(createSession(p).get('a')).toEqual({ kind: 'value', value: 5 });
  });

  it('evaluates only the locals reached from the result, directly or through other locals', () => {
    const text = 'input x = 2 in 0..10\na = { u = x * 2; dead = sqrt(-1); v = u + 1; v * 10 }';
    const p = program(text);
    expect(errors(p.diagnostics)).toEqual([]);
    expect(warnings(p.diagnostics)).toHaveLength(1);
    expect(warnings(p.diagnostics)[0]?.span).toMatchObject(pos(text, at(text, 'dead')));
    const s = createSession(p);
    expect(s.get('a')).toEqual({ kind: 'value', value: 50 });
    s.set('x', 0);
    expect(s.get('a')).toEqual({ kind: 'value', value: 10 });
  });

  it('fails the block when a needed local fails, at the failing expression', () => {
    const text = 'a = { bad = 1 / 0; bad + 5 }';
    const p = program(text);
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'a')).toMatchObject({ kind: 'error', message: expect.stringMatching(/division by zero/), span: pos(text, at(text, '1 / 0')) });
  });

  it('still validates names inside an unused local', () => {
    const text = 'a = { bad = nope + 1; 5 }';
    const p = program(text);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/unknown name/);
    expect(errs[0]?.span).toMatchObject(spanOf(text, 'nope'));
    expect(p.broken.has('a')).toBe(true);
  });

  it('still validates functions inside an unused local', () => {
    const text = 'a = { bad = nofn(1); 5 }';
    const p = program(text);
    expect(errors(p.diagnostics)).toHaveLength(1);
    expect(errors(p.diagnostics)[0]?.span).toMatchObject(pos(text, at(text, 'nofn')));
  });

  it('does not warn about a local used only inside a nested block', () => {
    const p = program('a = { w = 3; { w + 1 } }');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'a')).toEqual({ kind: 'value', value: 4 });
  });
});

describe('block dependencies', () => {
  it('depends only on the free names of the block, directly or through nested blocks', () => {
    const p = program('input x = 1 in 0..10\ninput y = 2 in 0..10\ninput unused = 3 in 0..10\na = { t = x * 2; { u = t + y; u } }');
    expect(p.diagnostics).toEqual([]);
    const a = p.definitions.find(d => d.name === 'a');
    expect(a?.deps).toEqual(new Set(['x', 'y']));
    for (const local of ['t', 'u']) expect(a?.deps.has(local)).toBe(false);
    for (const local of ['t', 'u']) expect(p.names.has(local)).toBe(false);
  });

  it('recomputes a block through a session when an input changes, directly and indirectly', () => {
    const p = program('input x = 1 in 0..10\nb = x + 1\na = { t = b * 2; t + 1 }\nother = 7');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    const changes: ReadonlySet<string>[] = [];
    s.subscribe(c => changes.push(c));
    expect(s.get('a')).toEqual({ kind: 'value', value: 5 });
    expect(s.set('x', 4)).toBeUndefined();
    expect(s.get('a')).toEqual({ kind: 'value', value: 11 });
    expect(changes).toHaveLength(1);
    expect(changes[0]?.has('a')).toBe(true);
    expect(changes[0]?.has('other')).toBe(false);
  });

  it('recomputes the tax block when income changes', () => {
    const p = program('input income = 85000 in 0..1000000\ntax = {\n  taxable = max(0, income - 14600)\n  low = min(taxable, 11600)\n'
      + '  middle = min(max(taxable - 11600, 0), 47150 - 11600)\n  high = max(taxable - 47150, 0)\n  low * 0.10 + middle * 0.12 + high * 0.22\n}');
    expect(p.diagnostics).toEqual([]);
    expect(p.definitions.find(d => d.name === 'tax')?.deps).toEqual(new Set(['income']));
    const s = createSession(p);
    s.set('income', 20000);
    expect((s.get('tax') as { value: number }).value).toBeCloseTo(540, 9);
  });

  it('gives a constant block no live dependencies and folds it', () => {
    const p = program('a = { u = 10; u * 100 }');
    expect(p.diagnostics).toEqual([]);
    expect(p.definitions.find(d => d.name === 'a')?.deps).toEqual(new Set());
    const c = createSession(p).compile('{ u = 10; u * 100 } + 1');
    expect(c.diagnostics).toEqual([]);
    expect(c.constant).toBe(1001);
    expect(c.deps).toEqual(new Set());
  });

  it('keeps an input-dependent compiled block live', () => {
    const p = program('input x = 2 in 0..10');
    const s = createSession(p);
    const c = s.compile('{ y = 2; y * x }');
    expect(c.diagnostics).toEqual([]);
    expect(c.constant).toBeUndefined();
    expect(c.deps).toEqual(new Set(['x']));
    expect(c.sourceDeps).toEqual(new Set(['x']));
    expect(c.evaluate()).toEqual({ kind: 'value', value: 4 });
    s.set('x', 5);
    expect(c.evaluate()).toEqual({ kind: 'value', value: 10 });
  });
});

describe('constant blocks in input metadata', () => {
  it('accepts a constant block as a range end', () => {
    const p = program('input x = 5 in 0..{ units = 10; units * 100 }');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs[0]).toMatchObject({ name: 'x', default: 5, range: { min: 0, max: 1000 } });
  });

  it('accepts constant blocks as a range start and as a default, including earlier constants', () => {
    const p = program('limit = 4\ninput x = { d = limit; d * 3 } in { lo = 1; -lo }..{ m = limit; m * 5 }');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs[0]).toMatchObject({ name: 'x', default: 12, range: { min: -1, max: 20 } });
  });

  it('rejects an input-dependent block as a range end at the block', () => {
    const text = 'input x = 5 in 0..10\ninput y = 1 in 0..{ k = x; k * 2 }';
    const p = program(text);
    expect(p.inputs.map(i => i.name)).toEqual(['x']);
    const errs = errors(p.diagnostics);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toMatch(/constant|depend/);
    expect(errs[0]?.span).toMatchObject(pos(text, at(text, '{')));
  });

  it('rejects an input-dependent block as a default at the block', () => {
    const text = 'input x = 5 in 0..10\ninput y = { k = x; k }';
    const p = program(text);
    expect(p.inputs.map(i => i.name)).toEqual(['x']);
    expect(errors(p.diagnostics)).toHaveLength(1);
    expect(errors(p.diagnostics)[0]?.message).toMatch(/constant|depend/);
    expect(errors(p.diagnostics)[0]?.span).toMatchObject(pos(text, at(text, '{')));
  });

  it('accepts a block whose input-dependent part is discarded by a leading constant `if`', () => {
    const p = program('input x = 5 in 0..10\ninput y = 1 in 0..{ k = 3; if(1, k * 2, x) }');
    expect(errors(p.diagnostics)).toEqual([]);
    expect(p.inputs[1]).toMatchObject({ name: 'y', range: { min: 0, max: 6 } });
  });
});

describe('parseExpression with blocks', () => {
  const p = program('input x = 4 in 0..10');
  const run = (text: string, x: number) => {
    const c = parseExpression(p, text, 'when');
    expect(c.diagnostics).toEqual([]);
    return evaluateExpr(c.expr!, name => (name === 'x' ? { kind: 'value', value: x } : undefined));
  };

  it('accepts a block as a whole condition, its numeric result, and a block as an operand', () => {
    expect(run('{ adjusted = x + 2; adjusted > 5 }', 4)).toEqual({ kind: 'value', value: 1 });
    expect(run('{ adjusted = x + 2; adjusted > 5 }', 3)).toEqual({ kind: 'value', value: 0 });
    expect(run('{ a = x - 3; a }', 3)).toEqual({ kind: 'value', value: 0 });
    expect(run('{ a = x - 3; a }', 7)).toEqual({ kind: 'value', value: 4 });
    expect(run('{ a = x + 2; a } > 5', 4)).toEqual({ kind: 'value', value: 1 });
    expect(run('{ a = x + 2; { b = a * 2; b } } > 11', 4)).toEqual({ kind: 'value', value: 1 });
    expect(run('{ y = 2; y * x }', 5)).toEqual({ kind: 'value', value: 10 });
  });

  it('reports only free names as dependencies', () => {
    const c = parseExpression(p, '{ y = 2; y * x }');
    expect(c.diagnostics).toEqual([]);
    expect(c.sourceDeps).toEqual(new Set(['x']));
    expect(c.deps).toEqual(new Set(['x']));
  });

  it.each([
    ['{ t = 2 }', 't = 2', /must end with an expression/],
    ['{}', '{}', /empty record/],
    ['{ t = 1; t = 2; t }', 't = 2', /already defined/],
    ['{ u = x; x = 2; u }', 'x;', /used before/],
    ['{ t = t + 1; t }', 't + 1', /can't refer to itself/],
    ['{ y = 2; nope * y }', 'nope', /unknown name/],
    ['{ y = 2; y', '', /missing/],
    ['{ y = 2; y } }', '} }', /unexpected/],
    ['{ x: 3 }', '{', /record/i],
  ])('positions errors in %s', (text, needle, message) => {
    const c = parseExpression(p, text, 'when');
    expect(c.diagnostics.length).toBeGreaterThanOrEqual(1);
    const d = errors(c.diagnostics)[0]!;
    expect(d.message).toMatch(message);
    expect(d.span).toMatchObject({ block: 'when', line: 1 });
    const offset = needle === '' ? text.length : needle === '} }' ? text.lastIndexOf('}') : text.indexOf(needle);
    if (text === '{ x: 3 }') {
      expect(d.span.start).toBeGreaterThanOrEqual(0);
      expect(d.span.start).toBeLessThanOrEqual(text.indexOf(':'));
    } else {
      expect(d.span.start).toBe(offset);
    }
  });

  it('keeps `;` outside a block an error in a binding expression', () => {
    const c = parseExpression(p, '{ y = 2; y }; 1');
    expect(c.expr).toBeUndefined();
    expect(c.diagnostics).toHaveLength(1);
    expect(c.diagnostics[0]?.span.start).toBe('{ y = 2; y }'.length);
  });
});

describe('review regressions (#224)', () => {
  it('returns an error, not a stack overflow, for a long chain of live locals', () => {
    const defs = Array.from({ length: 2001 }, (_, i) => i ? `t${i} = t${i - 1} + 1` : 't0 = x').join('; ');
    const p = program(`input x = 1\na = { ${defs}; t2000 }\nb = 2`);
    expect(errors(p.diagnostics)).toEqual([]);
    const results = evaluate(p);
    expect(results.get('a')).toMatchObject({ kind: 'error', message: expect.stringMatching(/nested too deeply/) });
    expect(results.get('b')).toEqual({ kind: 'value', value: 2 });
    const s = createSession(p);
    s.set('x', 2);
    expect(s.get('a')?.kind).toBe('error');
  });

  it('evaluates a moderate chain of live locals', () => {
    const defs = Array.from({ length: 100 }, (_, i) => i ? `t${i} = t${i - 1} + 1` : 't0 = x').join('; ');
    expect(value(program(`input x = 1\na = { ${defs}; t99 }`), 'a')).toEqual({ kind: 'value', value: 100 });
  });

  it('lets block locals shadow scoped constants, with scope errors kept', () => {
    const s = createSession(program('input x = 1'));
    const scoped = new Map([['value', 10]]);
    expect(s.compile('{ value = 2; value }', 'label', scoped).evaluate()).toEqual({ kind: 'value', value: 2 });
    expect(s.compile('{ v = value * 2; v }', 'label', scoped).evaluate()).toEqual({ kind: 'value', value: 20 });
    expect(s.compile('value + { value = 1; value }', 'label', scoped).evaluate()).toEqual({ kind: 'value', value: 11 });
    expect(errors(s.compile('{ value = value + 1; value }', 'label', scoped).diagnostics)[0]?.message).toMatch(/itself/);
    expect(errors(s.compile('{ a = value; value = 2; a }', 'label', scoped).diagnostics)[0]?.message).toMatch(/before its definition/);
    expect(s.compile('value', 'label', new Map([['value', Infinity]])).diagnostics[0]?.message).toMatch(/finite/);
  });
});

describe('input metadata messages name what is not constant (#234)', () => {
  it.each([
    ['input x = 5\ninput y = 1 in 0..{ k = x; k * 2 }', 'the range end depends on input "x" through "k"', '{ k'],
    ['input x = 5\ninput y = 1 in 0..x', 'the range end depends on input "x";', 'x\n'.slice(0, 1)],
    ['input x = 5\ninput y = 1 in { a = x; a - 10 }..10', 'the range start depends on input "x" through "a"', '{ a'],
    ['input x = 5\nz = x + 1\ninput y = { z } in 0..10', 'the default depends on "z", which depends on input "x"', '{ z'],
    ['input x = 5\nw = x * 2\nz = w + 1\ninput y = 1 in 0..z', 'the range end depends on "z", which depends on input "x"', 'z'],
    ['input x = 5\ninput y = 1\nz = if(0, x, y)\ninput t = z', 'the default depends on "z", which depends on input "y"', 'z'],
  ])('%s', (text, message, needle) => {
    const p = program(text);
    const d = errors(p.diagnostics);
    expect(d).toHaveLength(1);
    expect(d[0]!.message).toContain(message);
    expect(d[0]!.span.start).toBe(text.lastIndexOf(needle));
  });
});
