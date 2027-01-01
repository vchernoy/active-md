/*
 * Pattern diagnostics (#844): where a pattern error is positioned, the order of several missing
 * fields, no cascading warning after a redefinition error, and the hint for array patterns (not
 * supported) with their names still defined. Spans are asserted exactly.
 */
import { describe, expect, it } from 'vitest';
import { parse, type Diagnostic } from '../src/index.js';

const program = (text: string) => parse([{ id: 'r', text }]);
const errors = (text: string) => program(text).diagnostics.filter(d => d.severity === 'error');
const warnings = (text: string) => program(text).diagnostics.filter(d => d.severity === 'warning');
function span(text: string, needle: string, nth = 0) {
  let i = -1;
  for (let k = 0; k <= nth; k++) {
    i = text.indexOf(needle, i + 1);
    if (i < 0) throw new Error(`test bug: "${needle}" #${nth} not in ${JSON.stringify(text)}`);
  }
  const lineStart = text.lastIndexOf('\n', i - 1) + 1;
  return { block: 'r', start: i, end: i + needle.length, line: text.slice(0, i).split('\n').length, column: i - lineStart + 1 };
}
const only = (found: readonly Diagnostic[], message: string, at: ReturnType<typeof span>) => expect(found).toEqual([expect.objectContaining({ message, span: at })]);

describe('a number on the right of a pattern (#844)', () => {
  it('is reported at the right side, the value that is not a record', () => {
    const text = 'p = 5\n{ x } = p';
    only(errors(text), '"p" is a number, not a record, so it has no field "x"', span(text, 'p', 1));
  });
});

describe('several missing fields are reported in source order', () => {
  const order = (text: string) => errors(text).map(d => d.message.match(/field "(\w+)"/)![1]);
  it('at the top level, in a block, in a loop and with placeholders', () => {
    expect(order('p = { x: 1 }\n{ x, y, z } = p')).toEqual(['y', 'z']);
    expect(order('p = { x: 1 }\nd = { { x, y, z } = p; x }')).toEqual(['y', 'z']);
    expect(order('p = { x: 1 }\nd = { { x, y: _, z: _ } = p; x }')).toEqual(['y', 'z']);
    expect(order('p = { x: 1 }\n{ x, y: _, z: _ } = p')).toEqual(['y', 'z']);
    expect(order('d = for { x, y: _, z: _ } in [{ x: 1 }] do x')).toEqual(['y', 'z']);
  });
  it('at the top level, whichever of the names, placeholders and nested fields are missing', () => {
    expect(order('p = { x: 1 }\n{ x, y, z: _ } = p')).toEqual(['y', 'z']);
    expect(order('p = { q: 1 }\n{ x, y: _, z: _ } = p')).toEqual(['x', 'y', 'z']);
    expect(order('p = { q: 1 }\n{ w: _, x, y: _, z } = p')).toEqual(['w', 'x', 'y', 'z']);
    expect(order('p = { q: 1 }\n{ x, n: { u, v: _ } } = p')).toEqual(['x', 'n']);
  });
  it('when the name that carries a placeholder\'s check is a duplicate', () => {
    expect(errors('p = { x: 1, y: 2 }\ny = 1\n{ x, y, z: _ } = p').map(d => d.message)).toEqual([
      expect.stringContaining('"y" is already defined'), expect.stringContaining('"p" has no field "z"')]);
    expect(errors('p = { x: 1 }\n{ x, x, z: _ } = p').map(d => d.message)).toEqual([
      expect.stringContaining('"x" is already defined'), expect.stringContaining('"p" has no field "z"')]);
  });
  it('keeps the spans on the fields', () => {
    const text = 'p = { x: 1 }\nd = { { x, y: _, z: _ } = p; x }';
    expect(errors(text).map(d => d.span)).toEqual([span(text, 'y'), span(text, 'z')]);
  });
});

describe('no cascading warning after a redefinition error', () => {
  it('reports the error only, for the names of the redefining statement', () => {
    const text = 'fn h(r) { { a, b: _ } = r; { a, b } = r; a }';
    only(errors(text), '"a" is already defined in this block (line 1)', span(text, 'a', 1));
    expect(warnings(text)).toEqual([]);
  });
  it('still warns about unused locals of other statements', () => {
    const text = 'fn h(r) { u = 1; x = 2; x = 3; x }';
    expect(errors(text)).toHaveLength(1);
    expect(warnings(text).map(d => d.message)).toEqual(['the local "u" is not used by the block\'s result', 'the parameter "r" is not used by h']);
  });
});

describe('array patterns get a hint and their names stay defined (#844)', () => {
  const hint = 'array patterns are not supported; bind the array to a name and read x = a[0]';
  it('statement: one error, and no follow-up for the names', () => {
    const text = 'a = [1, 2]\n[x, y] = a\nd = x + y';
    only(program(text).diagnostics, hint, span(text, '[x, y]'));
  });
  it('statement with _ and a spread', () => {
    const text = 'a = [1, 2, 3]\n[x, _, ...c] = a\nd = x + c';
    only(program(text).diagnostics, hint, span(text, '[x, _, ...c]'));
  });
  it.each(['[x, y]\n= a', '[x, y] =\na', '[x,\n y]\n=\n a'])('statement over several lines: %j', pattern => {
    const text = `a = [1, 2]\n${pattern}\nd = x + y\ng = h`;
    const found = program(text).diagnostics;
    expect(found.map(d => d.message)).toEqual([hint, 'unknown name "h"']);
    expect(found[0]!.span).toMatchObject({ line: 2, column: 1 });
  });
  it.each([
    ['total = 3', 'total'],
    ['input n = 5 in 1..10', 'n'],
    ['fn sq(v) v * v', 'sq(2)'],
    ['{ u, v } = { u: 1, v: 2 }', 'u + v'],
  ])('statement without a right side: the next line is a statement of its own: %s', (next, use) => {
    const text = `a = [1, 2]\n[x, y] =\n${next}\nd = x + ${use}`;
    only(program(text).diagnostics, hint, span(text, '[x, y]'));
  });
  it('statement without a right side, before an assertion or another array pattern', () => {
    expect(errors('a = [1, 2]\n[x, y] =\nassert 1 > 2').map(d => d.message)).toEqual([hint, expect.stringContaining('assertion failed')]);
    expect(errors('a = [1, 2]\n[x, y] =\n[u, v] = a\nd = x + u').map(d => d.message)).toEqual([hint, hint]);
  });
  it('statement in a module whose brace is on the next line', () => {
    const text = 'a = 1\nb = 2\nc = 3\nmodule m\n{\n  [x, y] = [1, 2]\n  export { x }\n}\nd = a';
    only(program(text).diagnostics, hint, span(text, '[x, y]'));
    // The other errors that resume later than their own span.
    for (const line of ['x = 1 not\n  in [1]', 'input x = 0 in 0..10\n  == 10'])
      expect(errors(`a = 1\nb = 2\nc = 3\nmodule m\n{\n  ${line}\n  export { x }\n}\nd = a`)).toHaveLength(1);
  });
  it('a malformed record pattern still defines its names', () => {
    expect(errors('p = { x: 1, y: [1] }\n{ x, y[0] } = p\nd = x + y')).toHaveLength(1);
  });
  it('only the names the pattern would bind are defined', () => {
    const field = 'r = [{ x: 1 }, { x: 2 }]\n[{ x: a }, b] = r\nx = 1\nd = a + b + x';
    only(program(field).diagnostics, hint, span(field, '[{ x: a }, b]'));
    for (const element of ['xs[i]', 'p.i', 'f(i)', 'xs[0] + i']) {
      const text = `xs = [1, 2]\ni = 0\np = { i: 1 }\nfn f(v) v\n[${element}, y] = xs\nd = y + i`;
      only(program(text).diagnostics, hint, span(text, `[${element}, y]`));
    }
    const unknown = 'a = [1, 2]\n[q.r, f(1, z, 2)] = a\nd = z';
    expect(errors(unknown).map(d => d.message)).toEqual([hint, 'unknown name "z"']);
  });
  it('loop element, fold state, fold element and parameter', () => {
    const loop = 'a = [1]\nd = for [i, j] in a do i';
    only(errors(loop), hint, span(loop, '[i, j]'));
    const fold = 'd = fold [s, t] = [1, 2] for x in [1] do s';
    only(errors(fold), hint, span(fold, '[s, t]'));
    const item = 'd = scan s = 1 for [x, y] in [1] do s';
    only(errors(item), hint, span(item, '[x, y]'));
    const param = 'fn f([p, q]) p\nd = f(1)';
    expect(errors(param).map(d => d.message)).toEqual([hint]);
    expect(errors(param)[0]!.span).toEqual(span(param, '[p, q]'));
  });
  it('statement inside a block', () => {
    const text = 'fn h(r) { [x, y] = r; x }';
    only(errors(text), hint, span(text, '[x, y]'));
  });
  it('leaves an array literal that is not a pattern alone', () => {
    expect(errors('a = [1, 2]\nd = a[0]')).toEqual([]);
    expect(errors('[1, 2]')[0]!.message).not.toBe(hint);
  });
});
