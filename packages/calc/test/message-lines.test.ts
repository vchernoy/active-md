import { describe, expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

type Block = { id: string; text: string; line?: number };
const errors = (...blocks: Block[]) => parse(blocks).diagnostics.filter(d => d.severity === 'error');
/** One block whose text starts on document line 6. */
const at6 = (text: string) => errors({ id: 'calc-1', text, line: 6 }).map(d => d.message);

describe('lines named in messages are document lines (#772)', () => {
  it.each([
    ['rent = 1\nx = 2\nrent = 3', '"rent" is already defined on line 6; each name is defined once'],
    ['xs = [1]\nxs = [2]', '"xs" is already defined on line 6; each name is defined once'],
    ['a = b\nb = 1', '"b" is used before it is defined (line 7)'],
    ['xs = [b]\nb = 1', '"b" is used before it is defined (line 7)'],
    ['input h = 1 in [1, b]\nb = 2', '"b" is used before it is defined (line 7)'],
    ['assert b == 1\nb = 1', '"b" is used before it is defined (line 7)'],
    ['v = f(1)\nfn f(x) { x }', '"f" is defined later (line 7); a function must be defined above its calls'],
    ['a = {\n  t = 2\n  t * 3\n}\nb = t', 'unknown name "t"; "t" is local to the block on line 7'],
    ['ys = for x in [1] do x\nv = x', 'unknown name "x"; "x" is local to the for on line 6'],
    ['a = {\n  t = 1\n  t = 2\n  t\n}', '"t" is already defined in this block (line 7)'],
    ['a = {\n  u = t\n  t = 2\n  u\n}', '"t" is used before its definition in this block (line 8)'],
    ['a = {\n  p = { x: 1 }\n  p = { x: 2 }\n  p.x\n}', '"p" is already defined in this block (line 7)'],
    ['a = {\n  p = { x: 1 }\n  p = 2\n  1\n}', '"p" is already defined in this block (line 7)'],
    ['a = {\n  u = p.x\n  p = { x: 1 }\n  u\n}', '"p" is used before its definition in this block (line 8)'],
    // The same checks in each kind of statement.
    ...['input n = %', 'input n = 1 in 0..%', 'input n = 1 in [1, %]', 'input xs = [%]', 'xs = [1, %]', 'assert % == 1', 'fn g(x) { x + % }',
      'input s = "A" in ["A", text(%)]', 'input r = { a: 1 } in { a: [1, %] }'].flatMap(kind => [
      [kind.replace('%', '{\n  t = 1\n  t = 2\n  t\n}'), '"t" is already defined in this block (line 7)'],
      [kind.replace('%', '{\n  p = { x: 1 }\n  p = { x: 2 }\n  p.x\n}'), '"p" is already defined in this block (line 7)'],
      [`${kind.replace('%', 'f(1)')}\nfn f(x) { x }`, '"f" is defined later (line 7); a function must be defined above its calls'],
    ]),
    ['input s = "A" in ["A", {\n  p = { x: 1 }\n  p = { x: 2 }\n  "B"\n}]', '"p" is already defined in this block (line 7)'],
    ['p = {\n  x: 1,\n  x: 2\n}', 'the field "x" is already in this record (line 7)'],
    ['a = 1\nv = [1, 2', 'missing "]" for the array opened on line 7'],
    ['a = 1\nv = [1, 2][0', 'missing "]" for the index opened on line 7'],
    ['a = 1\nv = { t = 1', 'missing "}" for the block opened on line 7'],
    ['a = 1\nv = { x: 1', 'missing "}" for the record opened on line 7'],
    ['a = 1\nv = { x: 1,', 'missing "}" for the record opened on line 7'],
    ['a = 1\nx = if 1 then 2\nelse = 3', '"else" is a reserved word, so "else = …" can\'t define it; it was read as the else of the if on line 7, which has no else branch yet'],
  ])('%j', (text, message) => {
    expect(at6(text)).toContain(message);
  });

  it('names a line of another block in the document too, without the block', () => {
    const one = { id: 'calc-1', text: 'a = later\nrent = 1', line: 3 };
    const two = { id: 'calc-2', text: '\nlater = 2\nrent = 3', line: 20 };
    expect(errors(one, two).map(d => d.message)).toEqual([
      '"later" is used before it is defined (line 21)',
      '"rent" is already defined on line 4; each name is defined once',
    ]);
    // Spans stay block-relative; the host adds the block's line.
    expect(errors(one, two).map(d => [d.span.block, d.span.line])).toEqual([['calc-1', 1], ['calc-2', 3]]);
  });

  it('counts from 1 in each block without block lines, and names another block', () => {
    expect(errors({ id: 'b0', text: 'a = later\nrent = 1' }, { id: 'b1', text: 'later = 2\nx = 1\nx = 2\nrent = 3' }).map(d => d.message)).toEqual([
      '"later" is used before it is defined (line 1 of block b1)',
      '"x" is already defined on line 2; each name is defined once',
      '"rent" is already defined on line 2 of block b0; each name is defined once',
    ]);
  });

  it('uses each block\'s own line for its brackets, calls and continuations, even when hosts repeat an ID', () => {
    const [first, second] = [{ id: 'calc', text: 'a = 1\nv = [1, 2', line: 3 }, { id: 'calc', text: 'b = 1\nw = [1, 2', line: 20 }];
    expect(errors(first, second).map(d => d.message)).toEqual(['missing "]" for the array opened on line 4', 'missing "]" for the array opened on line 21']);
  });

  it('counts a local module\'s lines from the block\'s first line too, or names the host\'s module', () => {
    // The array opens on line 8.
    expect(at6('module m {\n  a = 1\n  v = [1, 2\n}')).toEqual(['missing "]" for the array opened on line 8']);
    const text = 'module m {\n  fn f(x) 1 / x\n  fn g(x)\n    f(x)\n  export { g }\n}\ny = m.g(0)';
    const failure = (block: Partial<Block> & { module?: string }) => createSession(parse([{ id: 'calc-1', text, ...block }])).get('y');
    expect(failure({ line: 6 })).toMatchObject({ kind: 'error', message: expect.stringMatching(/^division by zero \(in .*, called on line 9\)$/) });
    expect(failure({})).toMatchObject({ message: expect.stringMatching(/called on line 4\)$/) });
    expect(failure({ line: 6, module: 'rates' })).toMatchObject({ message: expect.stringMatching(/called in module rates\)$/) });
  });

  it('names no line in an expression of its own: the host shows where it is', () => {
    const session = createSession(parse([{ id: 'calc-1', text: 'a = 1', line: 6 }]));
    const message = (text: string) => session.compile(text).diagnostics[0]?.message;
    expect(message('{ t = 1; t } + t')).toBe('unknown name "t"; "t" is local to the block');
    expect(message('{ t = 1; t = 2; t }')).toBe('"t" is already defined in this block');
    expect(message('sum([1, 2')).toBe('missing "]" for the array');
    expect(message('[1, 2][0')).toBe('missing "]" for the index');
  });
});
