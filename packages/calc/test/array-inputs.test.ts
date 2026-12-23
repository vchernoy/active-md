import { describe, expect, it } from 'vitest';
import { arrayInputsRead, canonicalArrayInputs, checkInputValue, createSession, evaluate, MAX_ARRAY_INPUT_LENGTH, MAX_ARRAY_INPUT_TOTAL, parse } from '../src/index.js';

/** Array inputs (#86): an input whose value is an ordered sequence of finite numbers. */
const program = (text: string) => parse([{ id: 'b', text }]);
const errors = (text: string) => program(text).diagnostics.filter(d => d.severity === 'error').map(d => ({ message: d.message, line: d.span.line, column: d.span.column }));
const value = (s: ReturnType<typeof createSession>, name: string) => { const r = s.get(name); return r?.kind === 'value' ? r.value : r; };

const ORDER = 'base = 5\ninput extras = [20, base * 2] in 0..100\ninput qty = 2 in 1..9\ncount = len(extras)\nextrasTotal = sum(extras)\ninsured = sum(for x in extras do x == 10)\nlabels = for x in extras do x * qty\ntotal = qty * 50 + extrasTotal\nscaled = sum(labels)';

describe('declaration', () => {
  it('declares an array input with an ordered, frozen default and keeps it out of numeric lists', () => {
    const p = program('input extras = [30, -0, 10.5, 2] in -5..40\nn = len(extras)');
    expect(p.diagnostics).toEqual([]);
    expect(p.arrayInputs).toEqual([{ name: 'extras', default: [30, 0, 10.5, 2], range: { min: -5, max: 40 }, span: expect.objectContaining({ line: 1, column: 1 }) }]);
    expect(Object.is(p.arrayInputs![0]!.default[1], 0)).toBe(true);
    expect(Object.isFrozen(p.arrayInputs![0]!.default)).toBe(true);
    expect(p.names.get('extras')).toMatchObject({ kind: 'array', index: -1 });
    expect(p.inputs.map(i => i.name)).toEqual([]);
    expect(p.definitions.map(d => d.name)).toEqual(['n']);
    expect(p.definitions[0]!.deps).toEqual(new Set(['extras']));
  });

  it('accepts an empty default and no range; the empty set is a real empty array', () => {
    const p = program('input extras = []\nn = len(extras)\nt = sum(extras)\navg = mean(extras)');
    expect(p.diagnostics).toEqual([]);
    expect(p.arrayInputs![0]).toMatchObject({ default: [] });
    expect(p.arrayInputs![0]!.range).toBeUndefined();
    const s = createSession(p);
    expect([value(s, 'n'), value(s, 't')]).toEqual([0, 0]);
    expect(s.get('avg')).toMatchObject({ kind: 'error', message: 'mean of an empty array' });
    expect(s.allInputValues().get('extras')).toEqual([]);
  });

  it.each([
    ['input extras = [10, 200] in 0..100', 'the default member 200 is outside 0..100', 1, 21],
    ['input extras = [1] in 5..2', 'the range 5..2 is empty', 1, 23],
    ['input q = 3\ninput extras = [q]', 'the default member depends on input "q"; input metadata must be a constant', 2, 17],
    ['input extras = [later]\nlater = 1', '"later" is used before it is defined (line 2)', 1, 17],
    ['input extras = [1, 1 / 0]', 'division by zero', 1, 20],
    ['input extras = [[1], 2]', "every element of an array has the same type: element 1 is an array of numbers, element 2 is a number", 1, 22],
    ['input extras = range(1, 3)', "an array input's default is written as a list of constants, such as [10, 20] or []", 1, 16],
    ['input extras = [1] in [0, 1]..2', 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it', 1, 23],
  ])('rejects %j with a positioned error', (text, message, line, column) => {
    expect(errors(text)).toEqual([{ message, line, column }]);
  });

  it.each([
    ['range(1, 3)', "an array input's default is written as a list of constants, such as [10, 20] or []", 16],
    ['[[1], 2]', "every element of an array has the same type: element 1 is an array of numbers, element 2 is a number", 22],
  ])('keeps the array kind for an invalid array default %s', (initial, message, column) => {
    const p = program(`input extras = ${initial}\nn = len(extras)`);
    expect(p.names.get('extras')).toMatchObject({ kind: 'array', index: -1 });
    expect(p.diagnostics.filter(d => d.severity === 'error')).toEqual([
      expect.objectContaining({ message, span: expect.objectContaining({ line: 1, column }) }),
    ]);
    expect(p.inputs).toEqual([]);
    expect(p.arrayInputs).toBeUndefined();
    expect(createSession(p).get('n')).toMatchObject({ kind: 'error', message: 'depends on an error in extras' });
  });

  it('marks a broken array input as an error that its readers carry', () => {
    const p = program('input extras = [1, 2] in 0..1\nn = len(extras)');
    expect(p.broken.has('extras')).toBe(true);
    expect(p.arrayInputs).toBeUndefined();
    expect(createSession(p).get('n')).toMatchObject({ kind: 'error', message: 'depends on an error in extras' });
  });

  it(`limits one array input to ${MAX_ARRAY_INPUT_LENGTH} members and a document to ${MAX_ARRAY_INPUT_TOTAL}`, () => {
    const members = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i).join(', ');
    expect(errors(`input a = [${members(MAX_ARRAY_INPUT_LENGTH)}]`)).toEqual([]);
    expect(errors(`input a = [${members(MAX_ARRAY_INPUT_LENGTH + 1)}]`)).toEqual([
      { message: `an array input can have at most ${MAX_ARRAY_INPUT_LENGTH} members; the default has ${MAX_ARRAY_INPUT_LENGTH + 1}`, line: 1, column: 11 }]);
    const inputs = (n: number) => Array.from({ length: n }, (_, i) => `input a${i} = [${members(250)}]`).join('\n');
    expect(errors(inputs(8))).toEqual([]);
    expect(errors(inputs(9))).toEqual([{ message: `array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} members in one document`, line: 9, column: 12 }]);
  });

  it('is an array wherever a number is needed, and functions can read it', () => {
    expect(errors('input extras = [1]\nx = extras + 1')).toEqual([{ message: '"extras" is an array; use sum(extras), len(extras), mean(extras), min(extras) or max(extras) to get a number from it', line: 2, column: 5 }]);
    expect(errors('input extras = [1]\nx = extras == 1')[0]?.message).toBe('an array can\'t be compared with a number');
    const p = program('input extras = [1]\nfn f(n) { n + len(extras) }\nv = f(2)');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(value(s, 'v')).toBe(3);
    s.set('extras', [3, 4]);
    expect(value(s, 'v')).toBe(4);
    expect(errors('input extras = [1]\ninput extras = [2]')[0]?.message).toBe('"extras" is already defined on line 1; each name is defined once');
  });
});

describe('formulas and sessions', () => {
  it('keeps duplicate holdings aligned across reordering, actions and reset (#578)', () => {
    const p = program([
      'input funds = [2, 1, 2]', 'input shares = [7, 10, 4]',
      'holdings = for i in range(0, len(funds) - 1) do {fund: funds[i], qty: shares[i]}',
      'first = holdings[0].fund',
    ].join('\n'));
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('holdings')).toMatchObject({ items: [{ fund: 2, qty: 7 }, { fund: 1, qty: 10 }, { fund: 2, qty: 4 }] });
    const changes: string[][] = [];
    s.subscribe(names => changes.push([...names].sort()));
    expect(s.set('funds', [1, 2, 2])).toBeUndefined();
    expect(value(s, 'first')).toBe(1);
    // holdings was read, and its rows changed (#413).
    expect(changes).toEqual([['first', 'funds', 'holdings']]);
    expect(s.apply('{funds: [3, 0, -0], shares: [9, 9, 1]}')).toBeUndefined();
    expect([...s.allInputValues()]).toEqual([['funds', [3, 0, 0]], ['shares', [9, 9, 1]]]);
    s.reset();
    expect([...s.allInputValues()]).toEqual([['funds', [2, 1, 2]], ['shares', [7, 10, 4]]]);
  });

  it('reads the array with len, sum, for and a membership test, and recomputes only what changed', () => {
    const p = program(ORDER);
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    const names = ['count', 'extrasTotal', 'insured', 'total', 'scaled'];
    expect(names.map(n => value(s, n))).toEqual([2, 30, 1, 130, 60]);
    const changes: string[][] = [];
    s.subscribe(changed => changes.push([...changed].sort()));
    // Normalize -0 but retain the order of all members.
    expect(s.set('extras', [30, 20, -0])).toBeUndefined();
    expect(s.allInputValues().get('extras')).toEqual([30, 20, 0]);
    expect(Object.is((s.allInputValues().get('extras') as readonly number[])[2], 0)).toBe(true);
    expect(names.map(n => value(s, n))).toEqual([3, 50, 0, 150, 100]);
    // labels is a computed array nobody has read: reported whenever a name it reads changed (#413).
    expect(changes).toEqual([['count', 'extras', 'extrasTotal', 'insured', 'labels', 'scaled', 'total']]);
    // The same members in another order change extras, but the sums are unchanged.
    expect(s.set('extras', [20, 30, 0])).toBeUndefined();
    expect(changes[1]).toEqual(['extras', 'labels']);
    s.set('extras', [20, 30, -0]);
    expect(changes).toHaveLength(2);
    // Changing the numeric input leaves array-only readers alone.
    s.set('qty', 3);
    expect(changes[2]).toEqual(['labels', 'qty', 'scaled', 'total']);
  });

  it('rejects malformed, out-of-range and wrongly typed values atomically', () => {
    const s = createSession(program(ORDER));
    let notified = 0;
    s.subscribe(() => notified++);
    const sparse: number[] = [10]; sparse[2] = 20;
    const cases: [unknown, string][] = [
      [[10, 101], 'choose values from 0 to 100'],
      [[10, NaN], 'each value must be a finite number'],
      [[Infinity], 'each value must be a finite number'],
      [[10, '20'], 'each value must be a finite number'],
      [[[10]], 'each value must be a finite number'],
      [sparse, 'each value must be a finite number'],
      [20, '"extras" takes an array of numbers'],
      ['10,20', '"extras" takes an array of numbers'],
      [new Set([10]), '"extras" takes an array of numbers'],
      [Array.from({ length: MAX_ARRAY_INPUT_LENGTH + 1 }, (_, i) => i / 10), `choose at most ${MAX_ARRAY_INPUT_LENGTH} values`],
    ];
    for (const [v, message] of cases) expect(s.set('extras', v as number[])).toBe(message);
    expect(s.set('qty', [3] as unknown as number)).toBe('"qty" takes a number, not an array');
    expect(s.set('count', [1])).toBe('"count" is not an input');
    expect(s.allInputValues().get('extras')).toEqual([20, 10]);
    expect(s.inputValues().get('qty')).toBe(2);
    expect(notified).toBe(0);
  });

  it('never calls methods of a host value and never shares a mutable array', () => {
    const s = createSession(program(ORDER));
    const hostile = [30, 10];
    hostile.sort = () => { throw new Error('sort called'); };
    hostile.map = () => { throw new Error('map called'); };
    expect(s.set('extras', hostile)).toBeUndefined();
    hostile[0] = 99;
    const stored = s.allInputValues().get('extras') as number[];
    expect(stored).toEqual([30, 10]);
    expect(Object.isFrozen(stored)).toBe(true);
    expect(() => { stored.push(1); }).toThrow();
    expect(value(s, 'extrasTotal')).toBe(40);
  });

  it(`keeps every array input of a session within ${MAX_ARRAY_INPUT_TOTAL} members together`, () => {
    const text = Array.from({ length: 9 }, (_, i) => `input a${i} = []`).join('\n');
    const s = createSession(program(text));
    const full = Array.from({ length: 250 }, (_, i) => i);
    for (let i = 0; i < 8; i++) expect(s.set(`a${i}`, full)).toBeUndefined();
    expect(s.set('a8', [1])).toBe(`array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} values in one document`);
    expect(s.allInputValues().get('a8')).toEqual([]);
    // Replacing a value counts only the difference.
    expect(s.set('a0', full.slice(0, 200))).toBeUndefined();
    expect(s.set('a8', full.slice(0, 50))).toBeUndefined();
    expect(s.set('a8', full.slice(0, 51))).toBe(`array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} values in one document`);
  });

  it('applies the document cap to pure evaluate() overrides, in declaration order', () => {
    const p = program(Array.from({ length: 9 }, (_, i) => `input a${i} = []\nn${i} = len(a${i})`).join('\n'));
    const full = Array.from({ length: 250 }, (_, i) => i);
    const values = new Map<string, readonly number[]>(Array.from({ length: 9 }, (_, i) => [`a${i}`, full]));
    const results = evaluate(p, values);
    expect(Array.from({ length: 9 }, (_, i) => results.get(`n${i}`))).toEqual([
      ...Array.from({ length: 8 }, () => ({ kind: 'value', value: 250 })), { kind: 'value', value: 0 }]);
  });

  it('checks the document cap against the whole snapshot: one selection may grow while a later one shrinks', () => {
    const members = (n: number) => `[${Array.from({ length: n }, (_, i) => i).join(', ')}]`;
    // Defaults: a0 is empty, a1..a8 hold 250 each: 2,000 in all.
    const p = program(['input a0 = []', ...Array.from({ length: 8 }, (_, i) => `input a${i + 1} = ${members(250)}`), 'n0 = len(a0)', 'n8 = len(a8)'].join('\n'));
    expect(p.diagnostics).toEqual([]);
    const range = (n: number) => Array.from({ length: n }, (_, i) => i);
    // a0 grows to 100 and a8 shrinks to 0: 1,850 in the end, although a0 alone over the defaults would be 2,100.
    const shrinkGrow = new Map<string, readonly number[]>([['a0', range(100)], ['a8', []]]);
    const results = evaluate(p, shrinkGrow);
    expect([results.get('n0'), results.get('n8')]).toEqual([{ kind: 'value', value: 100 }, { kind: 'value', value: 0 }]);
    expect([...canonicalArrayInputs(p, shrinkGrow).keys()]).toEqual(['a0', 'a8']);
    // A snapshot whose final state is over the cap (100 + 1,750 + 160) loses its growing entries, from the
    // last declared, until it fits; the shrinking a8 is kept.
    const over = new Map<string, readonly number[]>([['a0', range(100)], ['a8', range(160)]]);
    expect([...canonicalArrayInputs(p, over).keys()]).toEqual(['a8']);
    expect(evaluate(p, over).get('n0')).toEqual({ kind: 'value', value: 0 });
    // An entry that accept refuses is left out first, so the rest can fit.
    expect([...canonicalArrayInputs(p, new Map([['a0', range(100)], ['a8', []]]), name => name !== 'a8').keys()]).toEqual([]);
  });

  it('turns a throwing Proxy into an error instead of an exception', () => {
    const p = program(ORDER);
    const s = createSession(p);
    const throwing = (key: string) => new Proxy([10], { get(target, k, receiver) { if (k === key) throw new Error('trap'); return Reflect.get(target, k, receiver); } });
    expect(s.set('extras', throwing('length'))).toBe('"extras" takes an array of numbers');
    expect(s.set('extras', throwing('0'))).toBe('"extras" takes an array of numbers');
    expect(checkInputValue(p, 'extras', throwing('0'))).toBe('"extras" takes an array of numbers');
    expect(evaluate(p, new Map([['extras', throwing('length')]])).get('extrasTotal')).toEqual({ kind: 'value', value: 30 });
    expect(s.allInputValues().get('extras')).toEqual([20, 10]);
  });

  it('resets array inputs to fresh defaults, including an empty default, as one change', () => {
    const s = createSession(program('input picked = []\ninput extras = [10, 20]\ninput qty = 1\nn = len(picked) + len(extras) + qty'));
    s.set('picked', [5]); s.set('extras', []); s.set('qty', 4);
    expect(value(s, 'n')).toBe(5);
    const changes: string[][] = [];
    s.subscribe(changed => changes.push([...changed].sort()));
    s.reset();
    expect([...s.allInputValues()]).toEqual([['qty', 1], ['picked', []], ['extras', [10, 20]]]);
    expect(value(s, 'n')).toBe(3);
    expect(changes).toEqual([['extras', 'n', 'picked', 'qty']]);
    s.reset();
    expect(changes).toHaveLength(1);
  });

  it('keeps numeric snapshots numeric while get returns the current input array', () => {
    const p = program(ORDER);
    const s = createSession(p);
    expect([...s.inputValues()]).toEqual([['qty', 2]]);
    expect(s.get('extras')).toEqual({ kind: 'array', items: [20, 10] });
    expect([...s.allInputValues()]).toEqual([['qty', 2], ['extras', [20, 10]]]);
    // A numeric snapshot saved before the input became an array can't change it.
    expect(checkInputValue(p, 'extras', 20)).toBe('"extras" takes an array of numbers');
    expect(checkInputValue(p, 'extras', [20, 10])).toBeUndefined();
    const results = evaluate(p, new Map<string, number | readonly number[]>([['extras', [30]], ['qty', 1]]));
    expect(results.get('total')).toEqual({ kind: 'value', value: 80 });
    // Invalid overrides are ignored, as for numbers.
    expect(evaluate(p, new Map([['extras', 5]])).get('extrasTotal')).toEqual({ kind: 'value', value: 30 });
    expect(evaluate(p, new Map([['extras', [5, 5]]])).get('extrasTotal')).toEqual({ kind: 'value', value: 10 });
  });

  it('passes current array inputs through array-returning functions, indexing and host reads', () => {
    const p = program('input picked = [30, 10] in 0..100\nfn above(xs, cutoff) for x in xs if x > cutoff then x\nchosen = above(picked, 15)\nfirst = chosen[0]');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    const before = s.get('picked');
    expect(before).toEqual({ kind: 'array', items: [30, 10] });
    expect(Object.isFrozen(before)).toBe(true);
    expect(before?.kind === 'array' && Object.isFrozen(before.items)).toBe(true);
    expect(s.get('chosen')).toEqual({ kind: 'array', items: [30] });
    expect(value(s, 'first')).toBe(30);
    s.set('picked', [40, 20]);
    expect(s.get('picked')).toEqual({ kind: 'array', items: [40, 20] });
    expect(s.get('chosen')).toEqual({ kind: 'array', items: [40, 20] });
    expect(value(s, 'first')).toBe(40);
    expect(before).toEqual({ kind: 'array', items: [30, 10] });
    s.reset();
    expect(value(s, 'first')).toBe(30);
  });

  it('compiles bindings that read the array: live, never folded to a constant, with the input as a dependency', () => {
    const s = createSession(program(ORDER));
    const c = s.compile('sum(for x in extras if x > 15 then x) + len(extras)');
    expect(c.diagnostics).toEqual([]);
    expect(c.constant).toBeUndefined();
    expect(c.deps.has('extras')).toBe(true);
    expect(c.evaluate()).toEqual({ kind: 'value', value: 22 });
    s.set('extras', [16, 17, 18]);
    expect(c.evaluate()).toEqual({ kind: 'value', value: 54 });
    expect(s.compile('extras').diagnostics[0]?.message).toContain('"extras" is an array; use sum(extras)');
    const rows = s.compileRows({ from: '0', next: 'row + 1', until: 'row >= len(extras)', cells: ['row'] });
    expect(rows.problems).toEqual([]);
    expect(rows.deps.has('extras')).toBe(true);
    expect(rows.evaluate(10).count).toBe(4);
  });

  it('reads a derived array of an array input live', () => {
    const s = createSession(program('input extras = [1, 2]\ndoubled = for x in extras do x * 2\nt = sum(doubled)'));
    expect(value(s, 't')).toBe(6);
    s.set('extras', [5]);
    expect(value(s, 't')).toBe(10);
  });

  it('lists the array inputs that names read, through definitions', () => {
    const p = program(ORDER + '\ninput other = []\nplain = qty + 1');
    expect(arrayInputsRead(p, ['total'])).toEqual(['extras']);
    expect(arrayInputsRead(p, ['plain', 'qty'])).toEqual([]);
    expect(arrayInputsRead(p, ['extras', 'other'])).toEqual(['extras', 'other']);
  });
});
