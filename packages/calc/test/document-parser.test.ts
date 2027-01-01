import { describe, expect, it } from 'vitest';
import { createDeclarations } from '../src/declarations.js';
import { blockLines, parseDocument, type SourceBlock } from '../src/document-parser.js';
import { withGlueHint } from '../src/line-continuation.js';
import type { Statement } from '../src/statement.js';
import { DEFAULT_LIMITS } from '../src/types.js';

const read = (...blocks: (string | SourceBlock)[]) => parseDocument(blocks.map((b, i) => typeof b === 'string' ? { id: `b${i}`, text: b } : b), DEFAULT_LIMITS, undefined);
const names = (statements: readonly Statement[]): string[] => statements.map(s => `${s.kind} ${s.name}`);

describe('the statements of a document', () => {
  it('reads every kind, over lines and ";", in all the blocks', () => {
    const { statements, diagnostics } = read('input a = 1 in 0..3; b = a\n  + 1\nfn f(x, { y }) x + y', '{ c, d: e } = r\nassert b > 0, "why"\nassert = 2');
    expect(names(statements)).toEqual(['input a', 'value b', 'function f', 'value c', 'value e', expect.stringMatching(/^assert /), 'value assert']);
    expect(statements[5]).toMatchObject({ message: 'why' });
    expect(diagnostics).toEqual([]);
  });

  it('goes on after an error, and keeps the names that the statement defines', () => {
    const { statements, diagnostics } = read('a = * 1\nb = 2\n1 + 2\nfn f(x) )\n{ c, d } = )\n{ x: 1; } ; e = 3');
    expect(names(statements)).toEqual(['broken a', 'value b', 'broken f', 'broken c', 'broken d', 'value e']);
    expect(statements[2]).toMatchObject({ function: true });
    expect(diagnostics.map(d => d.message)).toEqual(['a line must start with a name, "input" or "fn"', expect.any(String)]);
  });

  it.each([
    // An error that the parser meets on a later line belongs to the statement it started in (#362).
    ['a = 1 +\nb = 2', ['broken a']],
    ['a = 1 2\nb = 2', ['broken a', 'value b']],
    ['a = { x = 1\n x\nb = 2', ['broken a']],
    ['a = b\nnot\nin c\nd = 1', ['broken a', 'value d']],
    ['[x, y] =\nz = 1', ['broken x', 'broken y', 'value z']],
    ['input if = 1\n_ = 2\nsum = 3', ['value sum']],
  ])('resumes at the end of the statement: %j', (text, kept) => { expect(names(read(text).statements)).toEqual(kept); });

  it('keeps one diagnostic for a module with an error, wherever it is inside', () => {
    for (const body of ['a = * 1\n export { a }', 'a = 1', 'a = 1\n export { b }', 'a = b not\n in c\n export { a }']) {
      const { statements, diagnostics } = read(`module m { ${body} }\nx = 1`);
      expect([body, names(statements), diagnostics.length]).toEqual([body, ['value x'], 1]);
    }
  });

  it('doesn\'t define a name that is a module', () => {
    const { statements } = read('module m { a = 1\n export { a } }\nm = 2');
    expect(statements.at(-1)).toMatchObject({ kind: 'broken', name: 'm', error: { message: '"m" is already a module' } });
  });
});

describe('the lines of a document', () => {
  it('take a block\'s line when it is one, and the host\'s module', () => {
    const lines = blockLines([{ id: 'a', text: '', line: 4 }, { id: 'b', text: '', line: 0 }, { id: 'c', text: '', line: 1.5 }, { id: 'd', text: '' }]);
    expect([...lines]).toEqual([['a', 4]]);
    expect(lines.modules).toBeUndefined();
    expect(blockLines([{ id: 'a', text: '', module: 'rates' }]).modules).toEqual(new Map([['a', 'rates']]));
  });

  it('give an error where a newline was read as a space a hint, and nothing else', () => {
    const text = 'a = 1 -\nb\nc = nosuch';
    const { glues } = read({ id: 'x', text, line: 10 });
    expect(glues).toEqual([{ block: 'x', start: 6, end: 9, line: 11, prevLine: 10 }]);
    const at = (start: number, severity: 'error' | 'warning' = 'error', block = 'x') => withGlueHint({ severity, message: 'm', span: { block, start, end: start + 1, line: 1, column: 1 } }, glues).message;
    expect(at(8)).toBe('m (line 11 was read as a continuation of line 10; end line 10 with ";" to start a new statement)');
    expect([at(text.indexOf('nosuch')), at(8, 'warning'), at(8, 'error', 'y')]).toEqual(['m', 'm', 'm']);
  });
});

it('declares names, functions that hide a built-in, and modules', () => {
  const d = createDeclarations();
  d.declare('x', false);
  d.declare('sum', true);
  d.declare('len', false);
  d.declareModule('m');
  d.declareModule('order', { defaults: new Map(), target: 'order', declarations: new Map() });
  expect([...d.names]).toEqual(['x', 'sum', 'len', 'm', 'order']);
  expect(['sum', 'len', 'x'].map(d.isShadowed)).toEqual([true, false, false]);
  expect(['m', 'order', 'x'].map(d.isModule)).toEqual([true, true, false]);
  expect(d.moduleCount).toBe(2);
  expect(d.modules).toEqual(['m', 'order']);
  expect([...d.calculators.keys()]).toEqual(['order']);
});
