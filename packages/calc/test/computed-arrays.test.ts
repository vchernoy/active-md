import { describe, expect, it } from 'vitest';
import { createComputedArrays } from '../src/computed-arrays.js';
import { Budget } from '../src/budget.js';
import { evaluate, withArrays } from '../src/evaluate.js';
import { parse } from '../src/parser.js';
import { DEFAULT_LIMITS, type InputArray, type Program } from '../src/types.js';

function setup(text: string, maxSteps = DEFAULT_LIMITS.maxSteps, change: (program: Program) => Program = p => p) {
  const program = change(parse([{ id: 'c', text }]));
  const limits = { ...DEFAULT_LIMITS, maxSteps };
  const results = evaluate(program);
  const inputs = new Map<string, InputArray>((program.arrayInputs ?? []).map(i => [i.name, i.default]));
  const arrays = createComputedArrays(program, limits, withArrays(results, inputs), inputs, () => new Budget(maxSteps));
  const refresh = (...dirty: string[]) => { const changed = new Set<string>(); arrays.refresh(new Set(dirty), changed); return [...changed]; };
  return { arrays, results, inputs, refresh };
}

describe('the results of array names', () => {
  it('keeps a result until a name it reads changes it', () => {
    const { arrays, results, refresh } = setup('input n = 2\ninput m = 1\nxs = [n, 1]\nbig = [if n > 0 then 1 else 0]');
    const [xs, big] = [arrays.get('xs'), arrays.get('big')];
    expect(xs).toEqual({ kind: 'array', items: [2, 1] });
    expect(refresh('m')).toEqual([]);
    results.set('n', { kind: 'value', value: 3 });
    // Both read n; the result of one stays the same, and so does its object.
    expect(refresh('n')).toEqual(['xs']);
    expect(arrays.get('xs')).toEqual({ kind: 'array', items: [3, 1] });
    expect(arrays.get('big')).toBe(big);
  });

  it('reports an array that nobody has read, without its value', () => {
    expect(setup('input n = 2\nxs = [n]').refresh('n')).toEqual(['xs']);
  });

  it('reads array inputs afresh and leaves them out of what it reports', () => {
    const { arrays, inputs, refresh } = setup('input a = [1]\nxs = for x in a do x');
    expect(arrays.get('a')).toEqual({ kind: 'array', items: [1] });
    inputs.set('a', [2]);
    expect(arrays.get('a')).toEqual({ kind: 'array', items: [2] });
    expect(refresh('a')).toEqual(['xs']);
  });

  it('takes a dependency on a record as one on each of its fields, at any depth', () => {
    const text = 'input r = {at: {x: 1}, k: 2}\nxs = [r.at.x]';
    const reads = (dep: string) => setup(text, undefined, p => ({ ...p, arrayDeps: new Map([['xs', new Set([dep])]]) })).refresh('r.at.x');
    expect(['r', 'r.at', 'r.at.x', 'r.k'].map(reads)).toEqual([['xs'], ['xs'], ['xs'], []]);
  });

  it('takes an array with unknown dependencies as one that reads everything', () => {
    expect(setup('input n = 1\ninput m = 1\nxs = [n]', undefined, p => ({ ...p, arrayDeps: new Map() })).refresh('m')).toEqual(['xs']);
  });

  it('drops the arrays an update has no steps for, so that the next read evaluates them', () => {
    const { arrays, results, refresh } = setup('input n = 1\nxs = for x in range(1, 20) do x * n\nys = for x in range(1, 20) do x + n - n', 150);
    const ys = arrays.get('ys');
    expect([arrays.get('xs')?.kind, ys?.kind]).toEqual(['array', 'array']);
    results.set('n', { kind: 'value', value: 2 });
    expect(refresh('n')).toEqual(['xs', 'ys']);
    expect(arrays.get('ys')).toEqual(ys);
    expect(arrays.get('ys')).not.toBe(ys);
  });

  it('gives nothing for other names, and a frozen error for a failing array', () => {
    const { arrays } = setup('input n = 0\nxs = [1 / n]');
    expect(arrays.get('n')).toBeUndefined();
    const error = arrays.get('xs')!;
    expect(error.kind).toBe('error');
    expect(Object.isFrozen(error)).toBe(true);
  });
});
