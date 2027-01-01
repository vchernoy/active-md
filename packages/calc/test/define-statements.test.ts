import { describe, expect, it } from 'vitest';
import { defineStatements } from '../src/define-statements.js';
import { blockLines, parseDocument } from '../src/document-parser.js';
import { createLocalUses } from '../src/local-uses.js';
import { MissingAnalysis } from '../src/missing.js';
import { createProgramDraft } from '../src/program-draft.js';
import { resolveStatements } from '../src/resolve-statements.js';
import { StatementCheck } from '../src/statement-check.js';
import { DEFAULT_LIMITS, MAX_ARRAY_INPUT_TOTAL, type ArrayNormalizer, type Diagnostic, type Expr, type Span } from '../src/types.js';

type Options = { bindings?: ReadonlyMap<string, ArrayNormalizer>; missing?: MissingAnalysis; module?: string };
function define(text: string, { bindings, missing, module }: Options = {}) {
  const blocks = [...(module !== undefined ? [{ id: 'host', text: module, module: 'rates' }] : []), { id: 'c', text, line: 1 }];
  const lines = blockLines(blocks);
  const { statements } = resolveStatements(parseDocument(blocks, DEFAULT_LIMITS, undefined).statements, lines);
  return defineStatements(statements, { limits: DEFAULT_LIMITS, lines, bindings, missing });
}
const messages = (text: string, options?: Options): string[] => define(text, options).diagnostics.map(d => d.message);
const at = (start: number): Span => ({ block: 'c', start, end: start + 1, line: 1, column: start + 1 });
const ref = (name: string): Expr => ({ kind: 'ref', name, span: at(0) });

describe('defining the statements of a document', () => {
  it('gives every name its place and what it reads', () => {
    const { program, diagnostics } = define('input a = 1 in 0..2\ninput xs = [1, 2]\nr = { p: a, q: 1 }\nys = [a, 2]\nfn f(x) x + a\nz = ys[0] + f(1) + pi');
    expect(diagnostics).toEqual([]);
    expect([...program.names].map(([n, i]) => [n, i.kind, i.index])).toEqual([['a', 'input', 0], ['xs', 'array', -1], ['r', 'record', -1], ['r.p', 'value', 1], ['r.q', 'value', 2], ['ys', 'array', -1], ['f', 'function', -1], ['z', 'value', 3]]);
    // An array stands for what it reads; a record's fields share what the record reads; a constant is no dependency.
    expect(program.definitions.map(d => [...d.deps])).toEqual([[], ['a'], ['a'], ['a']]);
    expect(program.inputs.map(d => d.name)).toEqual(['a']);
    expect(program.arrayInputs).toMatchObject([{ name: 'xs', default: [1, 2] }]);
  });

  it('reports the problems of each statement in order, and breaks its name', () => {
    const { program, diagnostics } = define('a = b + c\nb = a\nb = 1\npi = 3\nfn f(x, y) x + g(1)\nz = f + f(1, 2)');
    expect(diagnostics.map(d => [d.name, d.message])).toEqual([
      ['a', expect.stringMatching(/^"b" is used before it is defined/)], ['a', expect.stringMatching(/^unknown name "c"/)],
      ['b', expect.stringMatching(/^"b" is already defined .*; each name is defined once$/)],
      ['pi', '"pi" shadows the built-in constant'],
      ['f', 'the parameter "y" is not used by f'], ['f', expect.stringMatching(/^unknown function "g"/)],
      ['z', '"f" is a function; call it as f(…)'],
    ]);
    expect([...program.broken.keys()]).toEqual(['a', 'f', 'z']);
    expect(program.broken.get('a')).toMatchObject({ name: 'a', message: expect.stringContaining('"b"') });
    expect(program.names.get('a')).toMatchObject({ index: -1 });
  });

  it('warns about an array that is always empty, unless it is a part of something', () => {
    expect(messages('xs = []')).toEqual([expect.stringMatching(/^"xs" is always an empty array/)]);
    expect(messages('r = { xs: [] }')).toEqual([]);
  });

  it('warns about a local only when no copy of its block reads it', () => {
    expect(messages('r = { t = 1; u = 2; { a: t, b: 3 } }')).toEqual(['the local "u" is not used by the block\'s result']);
  });

  it('leaves the locals of a host\'s module out of its hints', () => {
    const module = 'hosted = { t = 1; t }';
    expect(messages('x = t', { module })).toEqual(['unknown name "t"']);
    expect(messages('y = { t = 1; t }\nx = t', { module })).toEqual([expect.stringContaining('"t" is local to the block')]);
  });

  it('keeps an assertion to check later, unless it has a problem or reads an error', () => {
    const { assertions, diagnostics } = define('a = nosuch\nb = 1\nassert b == 1, "ok"\nassert a\nassert late\nlate = 1');
    expect(assertions).toMatchObject([{ message: 'ok', expr: { kind: 'bin' } }]);
    expect(diagnostics.slice(1)).toEqual([{ severity: 'error', span: expect.anything(), message: expect.stringMatching(/^"late" is used before it is defined/) }]);
  });

  it('asks the analysis of missing numbers about every definition', () => {
    const missing = () => new MissingAnalysis();
    expect(messages('a = none\nb = if a then 1 else 2', { missing: missing() })).toHaveLength(1);
    expect(messages('a = none\nassert a', { missing: missing() })).toHaveLength(1);
    expect(messages('a = none\ninput x = a in 0..1', { missing: missing() })).toHaveLength(1);
    expect(messages('a = none\nb = a ?? 1', { missing: missing() })).toEqual([]);
  });
});

describe('defining inputs', () => {
  it.each([
    ['input x = 5 in 0..2', 'the default 5 is outside 0..2'],
    ['input x = 5 in [1, 2]', 'the default 5 is not in the domain [1, 2]'],
    ['input x = "c" in ["a", "b"]', 'default is outside the string domain'],
    ['input x = [1, 9] in 0..3', 'the default member 9 is outside 0..3'],
    ['input x = ["c"] in ["a", "b"]', 'default member is outside the string domain'],
    ['input x = { a: 1 } in [{ a: 2 }]', 'default is outside the record domain'],
    ['input y = 1\ninput x = y', 'the default depends on input "y"; input metadata must be a constant'],
    ['input y = 1\nz = y\ninput x = 1 in 0..z', 'the range end depends on "z", which depends on input "y"; input metadata must be a constant'],
    ['input x = x', '"x" can\'t refer to itself'],
  ])('%s: %s', (text, message) => {
    const { program, diagnostics } = define(text);
    expect(diagnostics).toMatchObject([{ severity: 'error', name: 'x', message: expect.stringContaining(message) }]);
    expect(program.broken.has('x')).toBe(true);
  });

  it('tells every bound that is wrong', () => {
    expect(messages('input x = 1 in 2..0')).toEqual(['the range 2..0 is empty', 'the default 1 is outside 2..0']);
  });

  it('checks each part for its calls, then its depth, then its names', () => {
    // Wherever they are written. Another statement checks the names first.
    expect(messages('input x = nosuch + g(1) in late..h(2)\nlate = 1')).toEqual([
      'unknown function "g"', 'unknown name "nosuch"', expect.stringMatching(/^"late" is used before it is defined/), 'unknown function "h"',
    ]);
    expect(messages('x = nosuch + g(1)')).toEqual(['unknown name "nosuch"', 'unknown function "g"']);
    // `f249` is as deep as a function can be. The depth is told only when the calls are right, and before the names.
    const functions = `fn f0(x) x + 1\n${Array.from({ length: 249 }, (_, i) => `fn f${i + 1}(x) f${i}(x) + 1`).join('\n')}\n`;
    const tooDeep = expect.stringMatching(/^the calculation nests too deeply with the functions it calls/);
    expect(messages(`${functions}input x = nosuch + f249(1)`)).toEqual([tooDeep, 'unknown name "nosuch"']);
    expect(messages(`${functions}input x = f249(1) + g(1)`)).toEqual(['unknown function "g"']);
  });

  it('limits the members of all array inputs together, those in records included', () => {
    const list = (n: number): string => `[${Array.from({ length: n }, () => '0').join(', ')}]`;
    const record = (name: string, n: number): string => `input ${name} = { xs: ${list(n)}, k: 1 }`;
    const before = Array.from({ length: MAX_ARRAY_INPUT_TOTAL / 200 - 1 }, (_, i) => i % 2 ? record(`r${i}`, 200) : `input xs${i} = ${list(200)}`).join('\n');
    expect(messages(`${before}\n${record('last', 200)}`)).toEqual([]);
    const { program, diagnostics } = define(`${before}\n${record('last', 201)}`);
    expect(diagnostics).toMatchObject([{ name: 'last', message: `array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} members in one document` }]);
    expect([...program.broken.keys()]).toEqual(['last', 'last.k', 'last.xs']);
  });

  it('breaks the parts of a record input with it', () => {
    const { program } = define('input r = { a: 1, xs: [1] } in [{ a: 2, xs: [1] }]');
    expect([...program.names].map(([n, i]) => [n, i.kind])).toEqual([['r', 'record'], ['r.a', 'value'], ['r.xs', 'array']]);
    expect([...program.broken.keys()]).toEqual(['r', 'r.a', 'r.xs']);
  });

  it('takes the range of a number from its domain', () => {
    expect(define('input x = 2 in [3, 1, 2]').program.inputs).toMatchObject([{ range: { min: 1, max: 3 }, domain: [3, 1, 2] }]);
  });

  it('lets the host\'s rule order the members or reject one, at its place', () => {
    const sorted: ArrayNormalizer = Object.assign((items: number[]) => { const i = items.indexOf(9); if (i >= 0) return { index: i, message: 'no nine' }; items.sort((a, b) => a - b); return undefined; },
      { strings: (items: string[]) => { const i = items.indexOf('z'); if (i >= 0) return { index: i, message: 'no z' }; items.sort(); return undefined; } });
    const bindings = new Map([['x', sorted]]);
    expect(define('input x = [3, 1]', { bindings }).program.arrayInputs).toMatchObject([{ default: [1, 3] }]);
    expect(define('input x = ["b", "a"]', { bindings }).program.arrayInputs).toMatchObject([{ default: ['a', 'b'] }]);
    for (const text of ['input x = [3, 9]', 'input x = ["a", "z"]']) expect(define(text, { bindings }).diagnostics).toMatchObject([{ message: expect.stringMatching(/^no (nine|z)$/), span: { start: text.search(/9|"z"/) } }]);
    expect(messages('input x = [[1]]', { bindings })).toEqual(['selection controls require an array of numbers or strings']);
  });
});

describe('the program while it is made', () => {
  const draft = () => createProgramDraft({ firstAt: new Map(), lines: new Map() });

  it('replaces an array by what it reads, through other arrays', () => {
    const d = draft();
    d.addArray('xs', at(0), 'array', {}, ref('a'), new Set(['a']));
    d.addArray('ys', at(1), 'empty', {}, ref('xs'), new Set(['xs', 'b']));
    d.addValue({ name: 'v', nameSpan: at(2), span: at(2), expr: ref('ys') }, new Set(['ys', 'c']));
    const p = d.finish();
    expect([...p.arrayDeps!].map(([n, deps]) => [n, [...deps]])).toEqual([['xs', ['a']], ['ys', ['b', 'a']]]);
    expect([...p.definitions[0]!.deps]).toEqual(['c', 'b', 'a']);
    expect([...p.emptyArrays!]).toEqual(['ys']);
  });

  it('gives the expression of an array to its cell, and an input\'s reads its name', () => {
    const d = draft(), computed: { expr?: Expr } = {}, given: { expr?: Expr } = {};
    d.addArray('xs', at(0), { rows: new Map([['a', 'number']]) }, computed, ref('a'), new Set());
    d.addInputArray('ys', at(5), { of: 'array' }, given);
    expect([computed.expr, given.expr]).toMatchObject([{ name: 'a' }, { kind: 'ref', name: 'ys', span: { start: 5 } }]);
    const p = d.finish();
    expect([[...p.rowShapes!.keys()], [...p.nestedArrays!]]).toEqual([['xs'], [['ys', 'array']]]);
  });

  it('tells a name with an error, which its parts share', () => {
    const d = draft();
    d.addBroken('r', 'record', at(0), [{ severity: 'error', message: 'first', span: at(0) }, { severity: 'error', message: 'second', span: at(1) }], [['r.a', 'value']]);
    expect([d.isBroken('r'), d.isBroken('r.a'), d.isBroken('x')]).toEqual([true, true, false]);
    expect(d.finish().broken.get('r.a')).toMatchObject({ message: 'first', name: 'r' });
  });

  it('counts the members of all array inputs', () => {
    const d = draft(), half = Array.from({ length: MAX_ARRAY_INPUT_TOTAL / 2 }, () => 0);
    expect([d.hasRoomFor([...half, ...half]), d.hasRoomFor([...half, ...half, 0])]).toEqual([true, false]);
    d.addStructuredInput({ name: 'xs', default: half, span: at(0) });
    expect([d.hasRoomFor(half), d.hasRoomFor([...half, 0])]).toEqual([true, false]);
  });

  it('leaves out what the document doesn\'t have', () => {
    expect(Object.keys(draft().finish()).sort()).toEqual(['broken', 'definitions', 'functions', 'inputs', 'names']);
  });
});

it('checks a statement against the names above it', () => {
  const names = createProgramDraft({ firstAt: new Map([['late', at(9)], ['me', at(0)]]), lines: new Map() });
  names.addFunction({ name: 'f', params: ['x'], binders: ['x'], paramSpans: [at(0)], body: ref('x'), span: at(0), free: new Set(), depth: 1 }, at(0));
  const problems = (name: string, array = false): string[] => {
    const check = new StatementCheck('me', names, new Map());
    const reads = check.read(ref(name));
    if (array) check.checkArrayNames(reads); else check.checkNames(reads);
    return check.problems.map(d => d.message);
  };
  expect(['me', 'late', 'f', 'pi'].flatMap(n => problems(n))).toEqual(['"me" can\'t refer to itself', '"late" is used before it is defined (line 1)', '"f" is a function; call it as f(…)']);
  expect(problems('f', true)).toEqual([]);
});

it('reports an unused local once, as the author wrote it, and takes the warning back when a copy reads it', () => {
  const reported: Diagnostic[] = [];
  const uses = createLocalUses(w => { reported.push(w); });
  const unused = (name: string, start: number): Diagnostic => ({ severity: 'warning', span: at(start), message: `the local "${name}" is not used by the block's result` });
  const r = uses.of('r'), f = uses.of('f', [at(3)]);
  r.onUnusedLocal!(unused('a', 1));
  r.onUnusedLocal!(unused('a', 1));
  f.onUnusedLocal!(unused('p', 3));
  f.onUnusedLocal!(unused('b', 5));
  expect(reported.map(d => [d.name, d.message])).toEqual([['r', 'the local "a" is not used by the block\'s result'], ['f', 'the parameter "p" is not used by f'], ['f', 'the local "b" is not used by the block\'s result']]);
  expect(uses.withdrawn().size).toBe(0);
  r.onLocalUse!(at(1));
  expect([...uses.withdrawn()]).toEqual([reported[0]]);
});
