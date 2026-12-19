import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, MAX_DOMAIN_VALUES, canonicalArrayInputs, checkInputValue, createSession, evaluate, formatDomain, parse } from '../src/index.js';

/** Finite input domains (#566): `input h = 10 in [10, 15, 20]`. */

const program = (text: string, maxSteps = DEFAULT_LIMITS.maxSteps) => parse([{ id: 'calc', text }], { ...DEFAULT_LIMITS, maxSteps });
const errors = (text: string) => program(text).diagnostics.filter(d => d.severity === 'error')
  .map(d => ({ message: d.message, line: d.span.line, column: d.span.column }));

describe('finite input domains: declaration', () => {
  it('lists the values in written order, with the hull as the range', () => {
    const p = program('input h = 10 in [10, 15, 20]\ninput c = 24 in [0, 10, 12, 22, 24, 32]\ninput n = -1 in [3, -1, 0]');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.map(i => [i.name, i.default, i.domain, i.range])).toEqual([
      ['h', 10, [10, 15, 20], { min: 10, max: 20 }],
      ['c', 24, [0, 10, 12, 22, 24, 32], { min: 0, max: 32 }],
      ['n', -1, [3, -1, 0], { min: -1, max: 3 }],
    ]);
    expect(Object.isFrozen(p.inputs[0]!.domain)).toBe(true);
  });

  it('reads a domain from a constant array name or expression', () => {
    const p = program('filings = [0, 1, 2, 3]\ninput filing = 1 in filings\nstep = 5\ninput k = 10 in for i in range(1, 4) do i * step\ninput m = 2 in range(1, 3)');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.map(i => [i.name, i.domain])).toEqual([['filing', [0, 1, 2, 3]], ['k', [5, 10, 15, 20]], ['m', [1, 2, 3]]]);
  });

  it('evaluates the proven domain, so a branch the range analysis decides never reads an input (#586 review)', () => {
    const p = program('input x = 1 in 0..10\ninput h = 2 in [if x >= 0 then 2 else 3, 4]\ninput k = 5 in if x >= 0 then [5, 6] else [x]');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.map(i => [i.name, i.domain])).toEqual([['x', undefined], ['h', [2, 4]], ['k', [5, 6]]]);
    // A `for` at the top keeps its own array through simplification.
    expect(program('input x = 1 in 0..10\ninput f = 2 in for i in range(1, 3) do if x >= 0 then i * 2 else x').inputs[1]!.domain).toEqual([2, 4, 6]);
    expect(errors('input x = 1 in 0..10\ninput h = 2 in [if x > 0 then 2 else 3]')[0]!.message).toBe('the domain depends on input "x"; input metadata must be a constant');
  });

  it('writes -0 as 0 and accepts a domain over a newline', () => {
    const p = program('input z = 0 in [-0, 1]\ninput w = 1\n  in [1, 2]');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.map(i => i.domain)).toEqual([[0, 1], [1, 2]]);
    expect(Object.is(p.inputs[0]!.domain![0], 0)).toBe(true);
  });

  it('rejects a default outside the domain, at the default', () => {
    expect(errors('input h = 12 in [10, 15, 20]')).toEqual([{ message: 'the default 12 is not in the domain [10, 15, 20]', line: 1, column: 11 }]);
  });

  it('rejects repeated, empty, non-numeric and oversized domains, positioned', () => {
    expect(errors('input h = 10 in [10, 15, 10]')).toEqual([{ message: 'the domain lists 10 more than once; each value is listed once', line: 1, column: 26 }]);
    expect(errors('xs = [1, 1]\ninput h = 1 in xs')).toEqual([{ message: 'the domain lists 1 more than once; each value is listed once', line: 2, column: 16 }]);
    expect(errors('input h = 10 in []')).toEqual([{ message: 'a domain needs at least one value', line: 1, column: 17 }]);
    expect(errors('input h = 10 in 5')[0]).toMatchObject({ message: 'a domain is a list of numbers, such as in [10, 15, 20], or a range in a..b; this is a number', column: 17 });
    expect(errors('input h = 1 in [{a: 1}]')[0]!.message).toBe('a domain is a list of numbers; this is an array of records');
    expect(errors('input h = 1 in [[1], [2]]')[0]!.message).toBe('a domain is a list of numbers; this is an array of arrays');
    expect(errors(`input h = 1 in range(1, ${MAX_DOMAIN_VALUES + 1})`)).toEqual([{ message: `a domain can list at most ${MAX_DOMAIN_VALUES} values; this one has ${MAX_DOMAIN_VALUES + 1}`, line: 1, column: 16 }]);
    expect(program(`input h = 1 in range(1, ${MAX_DOMAIN_VALUES})`).diagnostics).toEqual([]);
  });

  it('needs a constant domain', () => {
    expect(errors('input x = 1\ninput h = 10 in [10, x]')).toEqual([{ message: 'the domain depends on input "x"; input metadata must be a constant', line: 2, column: 17 }]);
    expect(errors('input xs = [1]\ninput h = 1 in xs')[0]!.message).toContain('depends on input "xs"');
    expect(errors('input h = 1 in [1, 1 / 0]')).toEqual([{ message: 'division by zero', line: 1, column: 20 }]);
    expect(errors('input h = 1 in [1, later]\nlater = 2')[0]!.message).toBe('"later" is used before it is defined (line 2)');
  });

  it('rejects a numeric domain on a record input', () => {
    expect(errors('input r = {a: 1} in [1]')).toEqual([{ message: 'a domain cannot constrain a record input unless it lists records of the same shape', line: 1, column: 21 }]);
  });

  it('keeps an input that fails to declare a domain an error for its readers', () => {
    const p = program('input h = 12 in [10, 15]\nd = h * 2');
    expect(createSession(p).get('d')).toMatchObject({ kind: 'error' });
  });
});

describe('finite input domains: values', () => {
  const p = program('input h = 10 in [10, 15, 20]\nd = h * 2');

  it('checks reader values against the listed values, not the hull', () => {
    expect(checkInputValue(p, 'h', 15)).toBeUndefined();
    expect(checkInputValue(p, 'h', 12)).toBe('choose one of [10, 15, 20]');
    expect(checkInputValue(p, 'h', 25)).toBe('choose one of [10, 15, 20]');
    expect(checkInputValue(p, 'h', Number.NaN)).toBe('enter a number');
  });

  it('session.set keeps the current value on a non-member', () => {
    const s = createSession(p);
    expect(s.set('h', 15)).toBeUndefined();
    expect(s.set('h', 12)).toBe('choose one of [10, 15, 20]');
    expect(s.get('h')).toEqual({ kind: 'value', value: 15 });
    expect(s.get('d')).toEqual({ kind: 'value', value: 30 });
  });

  it('apply rejects a non-member and changes nothing', () => {
    const s = createSession(program('input h = 10 in [10, 15, 20]\ninput other = 1'));
    expect(s.apply('{ h: 11, other: 2 }')).toBe('"h" takes one of [10, 15, 20], not 11');
    expect(s.apply('{ h: other + 10, other: 2 }')).toBe('h: choose one of [10, 15, 20]');
    expect(s.inputValues()).toEqual(new Map([['h', 10], ['other', 1]]));
    expect(s.apply('{ h: 20 }')).toBeUndefined();
    expect(s.get('h')).toEqual({ kind: 'value', value: 20 });
  });

  it('checkApply rejects constant non-members, including folded ones and array members', () => {
    const s = createSession(program('input h = 10 in [10, 15, 20]\ninput picks = [] in [5, 10]\ninput x = 0 in 0..100'));
    expect(s.checkApply('{ h: 12 }')).toBe('"h" takes one of [10, 15, 20], not 12');
    expect(s.checkApply('{ h: 10 + 2 }')).toBe('"h" takes one of [10, 15, 20], not 12');
    expect(s.checkApply('{ h: -5 }')).toBe('"h" takes one of [10, 15, 20], not -5');
    expect(s.checkApply('{ picks: [5, 7] }')).toBe('"picks" takes one of [5, 10], not 7');
    // A live value is checked when the action runs; a constant member passes.
    expect(s.checkApply('{ h: x }')).toBeUndefined();
    expect(s.checkApply('{ h: 15, picks: [10, 5] }')).toBeUndefined();
    expect(s.checkApply('{ x: event.value }', 'x')).toBeUndefined();
  });

  it('evaluate and restore skip a non-member and keep the default', () => {
    expect(evaluate(p, new Map([['h', 12]])).get('d')).toEqual({ kind: 'value', value: 20 });
    expect(evaluate(p, new Map([['h', 20]])).get('d')).toEqual({ kind: 'value', value: 40 });
  });

  it('agrees with membership for every value near the domain (property)', () => {
    let seed = 566;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let round = 0; round < 50; round++) {
      const values = new Set<number>();
      const size = 1 + rand(8);
      while (values.size < size) values.add(rand(40) - 20 + (rand(2) ? 0.5 : 0));
      const domain = [...values];
      const def = domain[rand(domain.length)]!;
      const q = program(`input v = ${def} in [${domain.join(', ')}]\nw = v + 1`);
      expect(q.diagnostics).toEqual([]);
      expect(q.inputs[0]!.range).toEqual({ min: Math.min(...domain), max: Math.max(...domain) });
      const s = createSession(q);
      for (let t = 0; t < 20; t++) {
        const candidate = rand(44) - 22 + (rand(2) ? 0.5 : 0);
        const before = s.get('v');
        const problem = s.set('v', candidate);
        expect(problem === undefined).toBe(domain.includes(candidate));
        expect(s.get('v')).toEqual(problem ? before : { kind: 'value', value: candidate });
        expect(s.get('w')).toEqual({ kind: 'value', value: (s.get('v') as { value: number }).value + 1 });
      }
    }
  });
});

describe('finite input domains: array inputs', () => {
  it('constrains each member, as in a..b does', () => {
    const p = program('input extras = [5, 20] in [5, 10, 20]\ntotal = sum(extras)');
    expect(p.diagnostics).toEqual([]);
    expect(p.arrayInputs![0]).toMatchObject({ default: [5, 20], domain: [5, 10, 20], range: { min: 5, max: 20 } });
    expect(errors('input extras = [5, 7] in [5, 10, 20]')).toEqual([{ message: 'the default member 7 is not in the domain [5, 10, 20]', line: 1, column: 20 }]);
    expect(program('input extras = [] in [5, 10]').diagnostics).toEqual([]);
  });

  it('rejects a value with a non-member and keeps the current one', () => {
    const p = program('input extras = [5] in [5, 10, 20]\ntotal = sum(extras)');
    const s = createSession(p);
    expect(s.set('extras', [10, 20])).toBeUndefined();
    expect(s.set('extras', [10, 11])).toBe('choose values from [5, 10, 20]');
    expect(s.get('total')).toEqual({ kind: 'value', value: 30 });
    expect(canonicalArrayInputs(p, new Map<string, unknown>([['extras', [7]]]))).toEqual(new Map());
    expect(canonicalArrayInputs(p, new Map<string, unknown>([['extras', [20, 5]]]))).toEqual(new Map([['extras', [20, 5]]]));
  });
});

describe('finite input domains: analysis', () => {
  it('bounds lengths and folds comparisons by the domain hull', () => {
    const p = program('input h = 10 in [10, 15, 20]\nstarts = range(1881, 2026 - h)\nbig = h >= 10');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.lengthOf('starts')).toEqual({ min: 126, max: 136 });
    expect(s.compile('h >= 10').constant).toBe(1);
  });

  it('removes the index warning a wider range gave (the #577 fixture)', () => {
    const wide = program('input filing = 1 in 1..4\nrates = [10, 12, 22]\nr = rates[filing]');
    expect(wide.diagnostics.map(d => d.severity)).toEqual(['warning']);
    expect(program('input filing = 1 in [0, 1, 2]\nrates = [10, 12, 22]\nr = rates[filing]').diagnostics).toEqual([]);
  });
});

describe('formatDomain', () => {
  it('lists up to ten values, then how many more', () => {
    expect(formatDomain([1, 2, 3])).toBe('[1, 2, 3]');
    expect(formatDomain(Array.from({ length: 12 }, (_, i) => i))).toBe('[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, … 2 more]');
  });
});
