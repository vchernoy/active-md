import { describe, expect, it } from 'vitest';
import { createInputStore } from '../src/input-store.js';
import { CAPACITY_PROBLEM, createTransaction, type ValidateInput } from '../src/input-transaction.js';
import { parse } from '../src/parser.js';

const ones = (n: number) => Array.from({ length: n }, () => 1);
/** `n` in 0..10, and arrays of these lengths, named a0, a1, … */
function setup(...lengths: number[]) {
  const program = parse([{ id: 'c', text: ['input n = 2 in 0..10', ...lengths.map((n, i) => `input a${i} = [${ones(n).join(', ')}]`)].join('\n') }]);
  const inputs = createInputStore(program);
  return { inputs, begin: (validate?: ValidateInput) => createTransaction(program, inputs, { validate, keepEqualRecords: true }) };
}

describe('a transaction of inputs', () => {
  it('stores nothing before the commit, and then everything', () => {
    const { inputs, begin } = setup(2);
    const transaction = begin();
    expect([transaction.stage('n', 3), transaction.stage('a0', [5])]).toEqual([undefined, undefined]);
    expect([...inputs.all()]).toEqual([['n', 2], ['a0', [1, 1]]]);
    const dirty = new Set<string>();
    expect(transaction.commit(dirty)).toBeUndefined();
    expect([...inputs.all()]).toEqual([['n', 3], ['a0', [5]]]);
    expect([...dirty]).toEqual(['n', 'a0']);
  });

  it('refuses a value without staging it', () => {
    const { begin } = setup(1);
    const transaction = begin();
    expect(transaction.stage('n', 11)).toContain('from 0 to 10');
    expect(transaction.stage('a0', 'text')).toContain('array');
    expect(transaction.stage('nosuch', 1)).toContain('nosuch');
    expect(transaction.pending.size).toBe(0);
  });

  it('shows the host canonical values, as they are staged or all together', () => {
    const { inputs, begin } = setup(1);
    const seen: unknown[] = [];
    const staged = begin((name, value) => { seen.push([name, value, Object.isFrozen(value)]); return 'refused'; });
    expect(staged.stage('a0', [-0])).toBe('refused');
    expect(seen).toEqual([['a0', [0], true]]);
    const together = begin();
    together.stage('n', 3);
    expect(together.commit(new Set(), () => 'refused')).toBe('n: refused');
    expect(inputs.scalars.get('n')).toBe(2);
  });

  it('checks the limit on array members against the values that will be stored', () => {
    const { inputs, begin } = setup(...ones(7).map(() => 256), 200);
    // 1,992 members now: too many to grow the last one, unless another shrinks or the edit is replaced.
    const grow = begin();
    grow.stage('a7', ones(256));
    expect(grow.commit(new Set())).toBe(CAPACITY_PROBLEM);
    expect(inputs.members()).toBe(1992);
    const replaced = begin();
    replaced.stage('a7', ones(256));
    replaced.stage('a7', ones(208));
    expect(replaced.commit(new Set())).toBeUndefined();
    const move = begin();
    move.stage('a7', ones(256));
    move.stage('a0', []);
    expect(move.commit(new Set())).toBeUndefined();
    expect(inputs.members()).toBe(6 * 256 + 256);
  });

  it('knows when the staged values alone are too many', () => {
    const { begin } = setup(...ones(8).map(() => 0));
    const transaction = begin();
    for (let i = 0; i < 7; i++) transaction.stage(`a${i}`, ones(256));
    transaction.stage('a0', ones(256));
    expect(transaction.overflows()).toBe(false);
    transaction.stage('a7', ones(256));
    expect(transaction.overflows()).toBe(true);
  });
});
