import { describe, expect, it } from 'vitest';
import { canonicalArrayInputs, canonicalStructuredInput, canonicalStructuredInputs, checkInputValue } from '../src/input-values.js';
import { MAX_ARRAY_INPUT_LENGTH, MAX_ARRAY_INPUT_TOTAL, parse, type ArrayInput, type InputValue } from '../src/index.js';

const program = (text: string) => { const p = parse([{ id: 'b', text }]); expect(p.diagnostics.filter(d => d.severity === 'error')).toEqual([]); return p; };

describe('a value for an input', () => {
  const p = program('input n = 1 in 0..9\ninput d = 2 in [2, 4]\ninput free = 1\ninput w = "a" in ["a", "b"]\ninput xs = [1, 2] in array of 0..5\ninput r = { a: 1, s: "x" }\ny = n');
  it.each<[string, unknown, string | undefined]>([
    ['n', 9, undefined], ['n', 10, 'enter a number from 0 to 9'], ['n', NaN, 'enter a number'], ['free', Infinity, 'enter a number'], ['d', 4, undefined], ['d', 3, 'choose one of [2, 4]'],
    ['n', 'a', '"n" takes a number, not a string'], ['n', null, '"n" takes a number, not a missing one'], ['n', [1], '"n" takes a number, not an array'], ['n', { a: 1 }, '"n" takes a number, not a record'],
    ['w', 'b', undefined], ['w', 'c', '"w" is outside its string domain'], ['w', 1, '"w" takes a valid string of up to 4096 UTF-8 bytes'],
    ['xs', [5, 0], undefined], ['xs', [6], '"xs[0]" is outside 0..5'], ['xs', 1, '"xs" takes an array of numbers'], ['r', { a: 1, s: 'y' }, undefined],
    ['y', 1, '"y" is not an input'], ['z', 1, '"z" is not an input'],
  ])('%s: %j', (name, value, message) => { expect(checkInputValue(p, name, value as InputValue)).toBe(message); });
});

describe('an array of numbers from a host', () => {
  const input = { name: 'xs', default: [], range: { min: -5, max: 5 } } as unknown as ArrayInput;
  it('becomes a new frozen array with 0 for -0', () => {
    const given = [3, -0, 3], got = canonicalStructuredInput(input, given) as readonly number[];
    expect(got).toEqual([3, 0, 3]);
    expect([Object.isFrozen(got), got === given]).toEqual([true, false]);
  });

  it('is rejected whole, without an exception, for what it holds or how it behaves', () => {
    const throwing = new Proxy([1], { get: (_, key) => { if (key === 'length') throw new Error('no'); return 1; } });
    const long = new Proxy([1], { get: (t, key) => { if (key === 'length') return MAX_ARRAY_INPUT_LENGTH + 1; throw new Error(`read ${String(key)} of ${t.length}`); } });
    expect([[1, , 2], ['1'], [6], throwing, long].map(v => canonicalStructuredInput(input, v))).toEqual([
      'each value must be a finite number', 'each value must be a finite number', 'choose values from -5 to 5', '"xs" takes an array of numbers', 'choose at most 256 values',
    ]);
  });

  it('can be put in order by the rule of its control, whose message counts first', () => {
    const normalize = (items: number[]) => { items.sort((a, b) => a - b); return items.length > 2 ? { index: 2, message: 'choose two' } : undefined; };
    expect([[3, 1], [9, 1, 2]].map(v => canonicalStructuredInput({ ...input, normalize }, v))).toEqual([[1, 3], 'choose two']);
  });
});

describe('a snapshot', () => {
  const list = (n: number) => Array<number>(n).fill(1);
  const names = Array.from({ length: 9 }, (_, i) => `a${i}`);
  const p = program([...names.map(n => `input ${n} = []`), 'input big = [1, 2, 3]', 'input s = ["a"]'].join('\n'));

  it('keeps the values that are valid, and the defaults of the others', () => {
    expect(canonicalStructuredInputs(p, new Map<string, unknown>([['a0', [1]], ['a1', ['x']], ['s', ['b']], ['other', [1]]]))).toEqual(new Map<string, unknown>([['a0', [1]], ['s', ['b']]]));
    expect(canonicalStructuredInputs(p, new Map([['a0', [1]], ['a1', [2]]]), name => name !== 'a0')).toEqual(new Map([['a1', [2]]]));
    // Only flat arrays of numbers, for a host that knows no others.
    expect(canonicalArrayInputs(p, new Map<string, unknown>([['a0', [1]], ['s', ['b']]]))).toEqual(new Map([['a0', [1]]]));
  });

  it('drops the last arrays that grow once all are too large together, and counts the room that one that shrinks leaves', () => {
    const full = new Map<string, unknown>(names.map(n => [n, list(MAX_ARRAY_INPUT_LENGTH)]));
    const kept = canonicalStructuredInputs(p, full);
    expect([...kept.keys()]).toEqual(names.slice(0, 7));
    // 7 arrays of 256 and the 4 members of the defaults: 204 more fit, or 207 when `big` is empty.
    const rest = MAX_ARRAY_INPUT_TOTAL - 7 * MAX_ARRAY_INPUT_LENGTH;
    full.delete('a8');
    expect(canonicalStructuredInputs(p, new Map([...full, ['a7', list(rest - 1)]])).has('a7')).toBe(false);
    expect(canonicalStructuredInputs(p, new Map([...full, ['a7', list(rest - 1)], ['big', []]])).has('a7')).toBe(true);
  });
});
