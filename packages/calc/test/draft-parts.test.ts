/** The parts that the program is made of while its statements are checked. program-draft.ts puts them together. */
import { describe, expect, it } from 'vitest';
import { createDraftArrays } from '../src/draft-arrays.js';
import { createDraftDefinitions } from '../src/draft-definitions.js';
import { createDraftInputs } from '../src/draft-inputs.js';
import { createDraftNames } from '../src/draft-names.js';
import { createProgramDraft } from '../src/program-draft.js';
import { MAX_ARRAY_INPUT_TOTAL, type ArrayType, type Definition, type Expr, type Span } from '../src/types.js';

const at = (start: number): Span => ({ block: 'c', start, end: start + 1, line: 1, column: start + 1 });
const ref = (name: string): Expr => ({ kind: 'ref', name, span: at(0) });
const value = (name: string, deps: readonly string[] = [], string?: true): Definition => ({ kind: 'value', ...(string ? { string } : {}), name, expr: ref('e'), span: at(0), deps: new Set(deps) });
const number = (name: string, record?: string): Definition => ({ kind: 'input', name, ...(record ? { record } : {}), default: 1, span: at(0), deps: new Set() });
const text = (name: string, record?: string): Definition => ({ kind: 'input', text: true, name, ...(record ? { record } : {}), default: 'a', span: at(0), deps: new Set() });

describe('names', () => {
  it('have a position only when they have a definition, and keep their order', () => {
    const { names, add } = createDraftNames();
    add('b', 'value', at(1), 0);
    add('a', 'function', at(2));
    expect([...names]).toEqual([['b', { kind: 'value', span: at(1), index: 0 }], ['a', { kind: 'function', span: at(2), index: -1 }]]);
  });

  it('with an error exist, and share the first one with their parts', () => {
    const { names, broken, add, addBroken } = createDraftNames();
    add('a', 'value', at(0), 0);
    addBroken('r', 'record', at(5), [{ severity: 'error', message: 'first', span: at(6), name: 'other' }, { severity: 'error', message: 'second', span: at(7) }], new Map([['r.x', 'value'], ['r.xs', 'array']] as const));
    expect([...names].slice(1)).toEqual((['record', 'value', 'array'] as const).map((kind, i) => [['r', 'r.x', 'r.xs'][i], { kind, span: at(5), index: -1 }]));
    expect([...broken.keys()]).toEqual(['r', 'r.x', 'r.xs']);
    expect(broken.get('r')).toEqual({ severity: 'error', message: 'first', span: at(6), name: 'r' });
    expect(broken.get('r.xs')).toBe(broken.get('r'));
  });
});

describe('definitions', () => {
  it('get positions in order, in a list that grows', () => {
    const definitions = createDraftDefinitions(), { all } = definitions;
    expect([value('a'), number('n'), value('s', [], true), text('t')].map(d => definitions.add(d))).toEqual([0, 1, 2, 3]);
    expect(all.map(d => d.name)).toEqual(['a', 'n', 's', 't']);
    const done = definitions.finish();
    expect(done.definitions).toBe(all);
    expect([...done.strings]).toEqual(['s', 't']);
  });

  it('tell the inputs that a host sets, without the fields of a record input', () => {
    const definitions = createDraftDefinitions();
    for (const d of [text('t'), number('n'), number('r.a', 'r'), text('r.b', 'r'), number('m')]) definitions.add(d);
    const { inputs, textInputs, strings } = definitions.finish();
    expect([inputs, textInputs].map(list => list.map(d => d.name))).toEqual([['n', 'm'], ['t']]);
    expect([...strings]).toEqual(['t', 'r.b']);
  });

  it('give the fields of one computed record the same dependencies, and no one else', () => {
    const definitions = createDraftDefinitions(), alone = value('v', ['z']);
    definitions.add(value('r.a', ['b', 'a']), 'r');
    definitions.add(alone);
    definitions.add(value('q.a', ['c']), 'q');
    definitions.add(value('r.b', ['a', 'd']), 'r');
    const [first, second, third, last] = definitions.finish().definitions;
    expect([...first!.deps]).toEqual(['b', 'a', 'd']);
    expect(last!.deps).toBe(first!.deps);
    expect([...third!.deps]).toEqual(['c']);
    expect(second).toBe(alone);
  });
});

describe('arrays', () => {
  it('are listed by what they hold', () => {
    const { add, parts } = createDraftArrays(), rows = new Map([['a', 'number' as const]]);
    const types: [string, ArrayType][] = [['n', 'array'], ['s', 'strings'], ['e', 'empty'], ['r', { rows }], ['g', { of: 'strings' }]];
    for (const [name, type] of types) add(name, type, {}, ref(name));
    expect([...parts.arrays.keys()]).toEqual(['n', 's', 'e', 'r', 'g']);
    expect([[...parts.stringArrays], [...parts.emptyArrays], [...parts.rowShapes], [...parts.nestedArrays]]).toEqual([['s'], ['e'], [['r', rows]], [['g', 'strings']]]);
    expect(parts.rowShapes.get('r')).toBe(rows);
  });

  it('give their expression to the cell that their uses share', () => {
    const { add, parts } = createDraftArrays(), cell: { expr?: Expr } = {}, expr = ref('a');
    add('xs', 'array', cell, expr);
    expect([cell.expr, parts.arrays.get('xs')].map(e => e === expr)).toEqual([true, true]);
  });

  it('stand for what they read, through others, in the set that is given', () => {
    const { add, expand, parts } = createDraftArrays();
    const ofYs = new Set(['xs', 'b']);
    add('xs', 'array', {}, ref('a'), new Set(['a']));
    add('ys', 'array', {}, ref('xs'), ofYs);
    expect(parts.arrayDeps.get('ys')).toBe(ofYs);
    expect([...ofYs]).toEqual(['b', 'a']);
    const deps = new Set(['ys', 'c', 'a']);
    expect(expand(deps)).toBe(deps);
    expect([...deps]).toEqual(['c', 'a', 'b']);
  });

  it('stay a dependency when a reader sets them', () => {
    const { add, expand, parts } = createDraftArrays();
    add('xs', 'array', {}, ref('xs'));
    add('none', 'array', {}, ref('e'), new Set());
    expect([...expand(new Set(['xs', 'none', 'a']))]).toEqual(['xs', 'a']);
    expect([...parts.arrayDeps.keys()]).toEqual(['none']);
  });
});

it('inputs that are set as a whole share one limit on the members of their arrays', () => {
  const { add, hasRoomFor, arrayInputs, recordInputs } = createDraftInputs(), list = (n: number) => Array.from({ length: n }, () => 0);
  const rest = MAX_ARRAY_INPUT_TOTAL - 7;
  add({ name: 'xs', default: [1, 2], span: at(0) });
  add({ name: 'r', shape: new Map(), default: { a: 1, grid: [[1], [2, 3]] }, span: at(1) }); // two rows and three numbers
  expect([arrayInputs, recordInputs].map(l => l.map(i => i.name))).toEqual([['xs'], ['r']]);
  expect([hasRoomFor(list(rest)), hasRoomFor(list(rest + 1)), hasRoomFor({ a: 1, xs: list(rest + 1) })]).toEqual([true, false, false]);
  add({ name: 'ys', default: list(rest), span: at(2) });
  expect([hasRoomFor([]), hasRoomFor(5), hasRoomFor([0])]).toEqual([true, true, false]);
});

it('lists the parts of a finished program in a fixed order, each only when it has something', () => {
  const draft = createProgramDraft({ firstAt: new Map(), lines: new Map(), modules: ['m'] });
  draft.addStructuredInput({ name: 'r', shape: new Map(), default: {}, span: at(0) });
  draft.addRecord('r', at(0), new Map(), []);
  draft.addInputArray('xs', at(1), 'strings', {});
  draft.addArray('ys', at(2), 'array', {}, ref('xs'), new Set(['xs']));
  draft.addStructuredInput({ name: 'xs', type: 'strings', default: [], span: at(1) });
  draft.addInput({ kind: 'input', text: true, name: 't', default: '', span: at(3), deps: new Set() }, at(3));
  const program = draft.finish();
  expect(Object.keys(program)).toEqual(['definitions', 'names', 'broken', 'functions', 'modules', 'inputs', 'textInputs', 'records', 'strings', 'arrays', 'arrayDeps', 'stringArrays', 'arrayInputs', 'recordInputs']);
  // An input array reads nothing but itself.
  expect([...program.arrayDeps!.keys()]).toEqual(['ys']);
});
