import { describe, expect, it } from 'vitest';
import { parse, type InputConstraint } from '../src/index.js';
import { EMPTY } from '../src/length-deps.js';
import { arrayInputValue, inputValue } from '../src/length-inputs.js';
import { num, str } from '../src/length-values.js';
import { arrayInputDeclarations, programWorld } from '../src/length-world.js';

const program = (text: string) => {
  const p = parse([{ id: 'calc', text }]);
  expect(p.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return p;
};

describe('the names of a program', () => {
  const world = programWorld(program(`input k = 1 in 0..9
input free = 2
input word = "a"
input picks = [1, 2] in 1..9
input sizes = [1, 2] in array[2..4] of 0..5
input plan = { rate: 1, years: [1, 2], more: { days: [3] } }
xs = [k, 2]
two = 1 + 1
twice = k * 2
copy = picks
say = "b"`));

  it('are told apart, each by one question', () => {
    const kinds = (name: string): string[] => (['input', 'value', 'array', 'arrayInput'] as const).filter(kind => world[kind](name) !== undefined);
    expect(Object.fromEntries(['k', 'free', 'word', 'picks', 'sizes', 'plan.rate', 'plan.years', 'plan.more.days', 'xs', 'two', 'twice', 'copy', 'say', 'nothing'].map(n => [n, kinds(n).join()]))).toEqual({
      k: 'input', free: 'input', word: 'input', picks: 'arrayInput', sizes: 'arrayInput', 'plan.rate': 'input', 'plan.years': 'arrayInput', 'plan.more.days': 'arrayInput',
      xs: 'array', two: 'value', twice: 'value', copy: 'array', say: 'value', nothing: '',
    });
  });

  it('have the range that an input declares, and the number that a value is', () => {
    expect([world.input('k'), world.input('free'), world.input('word')]).toEqual([{ range: { min: 0, max: 9 } }, {}, { text: true }]);
    expect(world.value('two')).toBe(2);
    expect(world.value('twice')).toMatchObject({ kind: 'bin' });
    expect(world.arrayInput('picks')).toMatchObject({ range: { min: 1, max: 9 } });
    expect(world.arrayInput('sizes')).toMatchObject({ constraint: { kind: 'array', size: { min: 2, max: 4 } } });
  });
});

it('the arrays in a record input are declared with its constraint, when it has one', () => {
  const declared = arrayInputDeclarations(program('input a = { xs: [1], more: { ys: [2] }, n: 1 }\ninput b = { xs: [1], n: 1 } in { xs: array[1..3] of 0..5, n: 0..9 }\ninput c = [1]'));
  expect([...declared.keys()]).toEqual(['c', 'a.xs', 'a.more.ys', 'b.xs']);
  expect(declared.get('a.more.ys')).toEqual({});
  expect(declared.get('b.xs')).toMatchObject({ constraint: { kind: 'array', size: { min: 1, max: 3 } } });
});

describe('the value of an input', () => {
  const deps = new Set(['x']);

  it('is its range, whose ends are reached', () => {
    expect(inputValue('x', { range: { min: 1, max: 5 } })).toEqual(num(1, 5, { exact: true, deps, safe: true }));
    expect(inputValue('x', { range: { min: 1, max: Infinity } })).toEqual(num(-Infinity, Infinity, { deps, safe: true }));
    expect(inputValue('x', {})).toEqual(num(-Infinity, Infinity, { deps, safe: true }));
    expect(inputValue('x', { text: true })).toEqual(str(true));
  });

  it('is an array of any length when its size is not declared, which no check uses', () => {
    expect(arrayInputValue('x', { range: { min: 1, max: 5 } })).toEqual({ k: 'arr', safe: true, len: { min: 0, max: 256, exact: false, deps, loose: true }, elem: num(1, 5, { deps, safe: true }) });
    expect(arrayInputValue('x', {})).toMatchObject({ elem: { lo: -Infinity, hi: Infinity } });
  });

  it('follows a constraint through arrays and records', () => {
    const number: InputConstraint = { kind: 'number', range: { min: 0, max: 1 } };
    const size = (min: number, max: number, element: InputConstraint): InputConstraint => ({ kind: 'array', size: { min, max }, element });
    expect(arrayInputValue('x', { constraint: size(2, 4, number) })).toEqual({ k: 'arr', safe: true, len: { min: 2, max: 4, deps, exact: false, loose: false }, elem: num(0, 1, { deps, safe: true }) });
    expect(arrayInputValue('x', { constraint: size(3, 3, { kind: 'string', size: { min: 0, max: 9 } }) })).toMatchObject({ len: { exact: true }, elem: str(true) });
    expect(arrayInputValue('x', { constraint: size(0, 256, number) })).toMatchObject({ len: { loose: true } });
    const rows = arrayInputValue('x', { constraint: size(1, 2, { kind: 'record', fields: new Map([['a', number], ['b', size(1, 1, number)]]) }) });
    const row = rows.k === 'arr' && rows.elem?.k === 'rec' ? rows.elem : undefined;
    expect(row?.fields.get('a')?.force(EMPTY)).toMatchObject({ lo: 0, hi: 1 });
    expect(row?.fields.get('b')?.force(EMPTY)).toMatchObject({ k: 'arr', len: { min: 1, max: 1, exact: true } });
  });
});
