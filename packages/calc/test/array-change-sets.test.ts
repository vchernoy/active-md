/*
 * Computed arrays in change sets (#413). A computed array has no definition, so the definition pass
 * can't see it change. A session reports it when its value changed, if a host has read it, and
 * whenever a name it reads changed, if not.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse, type InputValue, type Program, type Session } from '../src/index.js';

function session(source: string) {
  const program = parse([{ id: 'b', text: source }]);
  expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const s = createSession(program);
  const heard: string[][] = [];
  s.subscribe(changed => heard.push([...changed].sort()));
  return { s, heard, last: () => heard[heard.length - 1] ?? [] };
}

const items = (r: unknown) => (r as { items: unknown }).items;

describe('computed arrays in change sets (#413)', () => {
  it('reports an array whose value changed, and get gives the new value', () => {
    const { s, last } = session('input n = 2 in 0..10\nxs = range(1, n)');
    expect(items(s.get('xs'))).toEqual([1, 2]);
    s.set('n', 3);
    expect(last()).toEqual(['n', 'xs']);
    expect(items(s.get('xs'))).toEqual([1, 2, 3]);
  });

  it('reports an unread array whenever a name it reads changed, without comparing', () => {
    const { s, last } = session('input n = 4 in 0..10\nxs = range(1, min(n, 3))');
    s.set('n', 5);
    expect(last()).toEqual(['n', 'xs']);
  });

  it("doesn't report a read array whose value stayed the same", () => {
    const { s, last } = session('input n = 4 in 0..10\nxs = range(1, min(n, 3))');
    expect(items(s.get('xs'))).toEqual([1, 2, 3]);
    s.set('n', 5);
    expect(last()).toEqual(['n']);
    s.set('n', 2);
    expect(last()).toEqual(['n', 'xs']);
    expect(items(s.get('xs'))).toEqual([1, 2]);
  });

  it("doesn't report or re-evaluate an array when an unrelated input changes", () => {
    const { s, last } = session('input n = 2 in 0..10\ninput m = 1 in 0..10\nxs = range(1, n)\ny = m * 2');
    const before = s.get('xs');
    s.set('m', 4);
    expect(last()).toEqual(['m', 'y']);
    // The cached, frozen result is the same object: nothing evaluated it again.
    expect(s.get('xs')).toBe(before);
    expect(Object.isFrozen(before)).toBe(true);
  });

  it('keeps the same object when a read array is evaluated again and stays the same', () => {
    const { s } = session('input n = 4 in 0..10\nxs = range(1, min(n, 3))');
    const before = s.get('xs');
    s.set('n', 5);
    expect(s.get('xs')).toBe(before);
  });

  it('get returns the same frozen result until a change', () => {
    const { s } = session('input n = 2 in 0..10\nxs = range(1, n)');
    const a = s.get('xs');
    expect(s.get('xs')).toBe(a);
    s.set('n', 3);
    const b = s.get('xs');
    expect(b).not.toBe(a);
    expect(s.get('xs')).toBe(b);
  });

  it('follows arrays built from arrays, and arrays read through a function', () => {
    const { s, last } = session([
      'input n = 2 in 0..10',
      'fn upto(k) range(1, k)',
      'xs = range(1, n)',
      'ys = for x in xs do x * 10',
      'zs = upto(n + 1)',
      'other = [1, 2]',
    ].join('\n'));
    for (const name of ['xs', 'ys', 'zs', 'other']) s.get(name);
    s.set('n', 3);
    expect(last()).toEqual(['n', 'xs', 'ys', 'zs']);
    expect(items(s.get('ys'))).toEqual([10, 20, 30]);
    expect(items(s.get('zs'))).toEqual([1, 2, 3, 4]);
  });

  it('matches a record field the array reads', () => {
    const { s, last } = session('input n = 2 in 0..10\nr = { k: n, j: 1 }\nxs = range(1, r.k)');
    s.get('xs');
    s.set('n', 3);
    expect(last()).toContain('xs');
    expect(items(s.get('xs'))).toEqual([1, 2, 3]);
  });

  it('reports arrays of records that change', () => {
    const { s, last } = session('input n = 2 in 0..10\nrows = for i in range(1, n) do { i: i, sq: i * i }');
    expect(items(s.get('rows'))).toEqual([{ i: 1, sq: 1 }, { i: 2, sq: 4 }]);
    s.set('n', 3);
    expect(last()).toEqual(['n', 'rows']);
    expect(items(s.get('rows'))).toEqual([{ i: 1, sq: 1 }, { i: 2, sq: 4 }, { i: 3, sq: 9 }]);
  });

  it('reports an array built from an array input', () => {
    const { s, last } = session('input sel = [1, 2] in 0..10\ndoubled = for v in sel do v * 2');
    expect(items(s.get('doubled'))).toEqual([2, 4]);
    s.set('sel', [3]);
    expect(last()).toEqual(['doubled', 'sel']);
    expect(items(s.get('doubled'))).toEqual([6]);
  });

  it('reports changes to and from an error, and between different errors', () => {
    const { s, last } = session('input n = 1 in 0..10\nxs = range(1, min(n, 5) * 4000)');
    expect(s.get('xs')?.kind).toBe('array');
    s.set('n', 3);
    expect(last()).toEqual(['n', 'xs']);
    expect(s.get('xs')).toMatchObject({ kind: 'error', message: 'range(1, 12000) would have 12000 elements (limit 10000)' });
    s.set('n', 4);
    expect(last()).toEqual(['n', 'xs']);
    expect(s.get('xs')).toMatchObject({ kind: 'error', message: 'range(1, 16000) would have 16000 elements (limit 10000)' });
    s.set('n', 5);
    s.set('n', 6);
    // The same message at the same position: the same result, so not reported.
    expect(last()).toEqual(['n']);
    s.set('n', 1);
    expect(last()).toEqual(['n', 'xs']);
    expect(items(s.get('xs'))).toHaveLength(4000);
  });

  it('reset and apply follow the same rules', () => {
    const { s, last, heard } = session('input n = 2 in 0..10\nxs = range(1, n)\nflat = range(1, min(n, 2))');
    s.get('xs');
    s.get('flat');
    s.set('n', 5);
    expect(last()).toEqual(['n', 'xs']);
    s.reset();
    expect(last()).toEqual(['n', 'xs']);
    expect(items(s.get('xs'))).toEqual([1, 2]);
    expect(s.apply('{ n: 4 }')).toBeUndefined();
    expect(last()).toEqual(['n', 'xs']);
    expect(items(s.get('xs'))).toEqual([1, 2, 3, 4]);
    const calls = heard.length;
    expect(s.apply('{ n: 4 }')).toBeUndefined();
    expect(heard.length).toBe(calls);
  });

  it("keeps a frozen error, so a host can't change what later calls return", () => {
    const { s, last } = session('input n = 2 in 0..9\nys = for i in range(1, n) do 1 / (i - 2)');
    const e = s.get('ys') as { kind: string; message: string; span?: object };
    expect(e.kind).toBe('error');
    expect(Object.isFrozen(e)).toBe(true);
    expect(Object.isFrozen(e.span)).toBe(true);
    expect(() => { e.message = 'mutated'; }).toThrow();
    s.set('n', 3);
    // Still the same error at the same place: not reported.
    expect(last()).toEqual(['n']);
    expect(s.get('ys')).toBe(e);
  });

  it('shares one step budget across the arrays a pass evaluates again', () => {
    // The four arrays together cost far more than the limit, so one pass can't evaluate them all again.
    const limits = { ...DEFAULT_LIMITS, maxSteps: 9_000 };
    const text = 'input n = 1 in 0..9\n' + [0, 1, 2, 3].map(i => `a${i} = for x in range(1, 1000 + n) do x + ${i}`).join('\n');
    const program = parse([{ id: 'b', text }], limits);
    expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const s = createSession(program, limits);
    const heard: string[][] = [];
    s.subscribe(changed => heard.push([...changed].sort()));
    const before = [0, 1, 2, 3].map(i => s.get(`a${i}`));
    for (const r of before) expect(r?.kind).toBe('array');
    s.set('n', 2);
    // Every array changed and is reported, whether it was evaluated again or dropped from the cache.
    expect(heard).toEqual([['a0', 'a1', 'a2', 'a3', 'n']]);
    // Each get gives the current value, with its own budget.
    for (const i of [0, 1, 2, 3]) {
      const got = items(s.get(`a${i}`)) as number[];
      expect(got).toHaveLength(1002);
      expect(got[1001]).toBe(1002 + i);
    }
  });

  it('follows a record input, field by field and replaced whole', () => {
    const { s, last } = session('input r = {a: 1, k: 2} in {a: number, k: number}\nxs = range(1, r.k)\nys = range(1, r.a)');
    expect(items(s.get('xs'))).toEqual([1, 2]);
    expect(items(s.get('ys'))).toEqual([1]);
    s.set('r', { a: 1, k: 3 });
    expect(last()).toContain('xs');
    expect(last()).not.toContain('ys');
    expect(items(s.get('xs'))).toEqual([1, 2, 3]);
  });

  it('drops arrays the budget did not reach and reports them, even when their value is the same', () => {
    // Every array is unchanged by n = 2, and all of them together cost more than one budget.
    const limits = { ...DEFAULT_LIMITS, maxSteps: 9_000 };
    const names = [0, 1, 2, 3, 4, 5].map(i => `a${i}`);
    const text = 'input n = 1 in 0..9\n'
      + names.map((name, i) => `${name} = for x in range(1, 1000 + min(n, 1)) do x + ${i}`).join('\n');
    const program = parse([{ id: 'b', text }], limits);
    expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const s = createSession(program, limits);
    const heard: string[][] = [];
    s.subscribe(changed => heard.push([...changed]));
    const before = names.map(name => s.get(name));
    for (const r of before) expect(r?.kind).toBe('array');
    s.set('n', 2);
    const [first, ...reported] = heard[0]!;
    expect(first).toBe('n');
    // The arrays the budget covered came out unchanged: not reported, and the same object as before.
    const kept = names.length - reported.length;
    expect(kept).toBeGreaterThan(0);
    expect(reported.length).toBeGreaterThan(0);
    // The budget is spent in document order, so the ones it didn't reach are the last ones, in order.
    expect(reported).toEqual(names.slice(kept));
    names.forEach((name, i) => {
      const now = s.get(name);
      if (i < kept) expect(now).toBe(before[i]);
      else expect(now).not.toBe(before[i]);
      // Each is still a value, never the shared budget's "too many steps".
      expect(now).toEqual(before[i]);
    });
    // A dropped array was read again, so the next pass starts from the same state as the first.
    s.set('n', 3);
    expect(heard[1]).toEqual(heard[0]);
  });

  it("doesn't report an array that reads another field of the same record", () => {
    const { s, last } = session([
      'input n = 2 in 0..10',
      'input m = 1 in 0..10',
      'input r = {a: 1, k: 2, q: {z: 1, w: 1}, xs: [1]} in {a: number, k: number, q: {z: number, w: number}, xs: array of number}',
      'd = { k: n, j: m, q: { z: m, w: n } }',
      'dk = range(1, d.k)',
      'dz = range(1, d.q.z)',
      'ra = range(1, r.a)',
      'rz = range(1, r.q.z)',
      'rx = for x in r.xs do x * 2',
      'whole = [d]',
      'group = [r.q]',
      'all = [r]',
    ].join('\n'));
    const base = { a: 1, k: 2, q: { z: 1, w: 1 }, xs: [1] };
    // No array has been read, so each name below is reported only because something it reads changed.
    s.set('m', 3);
    expect(last()).toEqual(['d.j', 'd.q.z', 'dz', 'm', 'whole']);
    s.set('n', 3);
    expect(last()).toEqual(['d.k', 'd.q.w', 'dk', 'n', 'whole']);
    s.set('r', { ...base, a: 2 });
    expect(last()).toEqual(['all', 'r', 'r.a', 'ra']);
    s.set('r', { ...base, a: 2, k: 3 });
    expect(last()).toEqual(['all', 'r', 'r.k']);
    s.set('r', { ...base, a: 2, k: 3, q: { z: 1, w: 2 } });
    expect(last()).toEqual(['all', 'group', 'r', 'r.q.w']);
    s.set('r', { ...base, a: 2, k: 3, q: { z: 2, w: 2 } });
    expect(last()).toEqual(['all', 'group', 'r', 'r.q.z', 'rz']);
    s.set('r', { ...base, a: 2, k: 3, q: { z: 2, w: 2 }, xs: [1, 2] });
    expect(last()).toEqual(['all', 'r', 'r.xs', 'rx']);
  });

  it('reports arrays in document order, and looks up only the arrays a change reaches', () => {
    const program = parse([{ id: 'b', text: [
      'input n = 2 in 0..10', 'input m = 2 in 0..10',
      'c = range(1, m + n)', 'a = range(1, n)', 'b = for x in a do x + m', 'z = range(1, m)',
    ].join('\n') }]);
    let lookups = 0;
    class Counted extends Map<string, ReadonlySet<string>> { override get(name: string) { lookups++; return super.get(name); } }
    const s = createSession({ ...program, arrayDeps: new Counted(program.arrayDeps) } as Program);
    lookups = 0;
    const heard: string[][] = [];
    s.subscribe(changed => heard.push([...changed]));
    s.set('m', 3);
    s.set('n', 3);
    s.apply('{ m: 4, n: 4 }');
    expect(heard).toEqual([['m', 'c', 'b', 'z'], ['n', 'c', 'a', 'b'], ['n', 'm', 'c', 'a', 'b', 'z']]);
    expect(lookups).toBe(0);
  });

  it('reports every computed array on any change when a program has no known deps', () => {
    const { arrayDeps: _, ...program } = parse([{ id: 'b', text: 'input n = 2 in 0..10\ninput m = 1 in 0..10\nxs = range(1, n)\nys = range(1, m)' }]);
    const s = createSession(program as Program);
    const heard: string[][] = [];
    s.subscribe(changed => heard.push([...changed]));
    s.set('m', 3);
    expect(heard).toEqual([['m', 'xs', 'ys']]);
  });
});

describe('computed arrays in change sets: random documents', () => {
  /** The rule before the exact one: a name matched every name in the same record, up or down. */
  const loose = (program: Program, changed: ReadonlySet<string>): Set<string> => {
    const up = (name: string) => name.split('.').map((_, i, parts) => parts.slice(0, i + 1).join('.'));
    const touched = new Set([...changed].flatMap(up));
    return new Set([...program.arrayDeps ?? []].filter(([, deps]) => [...deps].some(d => up(d).some(p => touched.has(p)))).map(([name]) => name));
  };

  it('reports every array whose value changed, and none the looser record rule would not', () => {
    let seed = 413;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
    const pick = <T,>(xs: readonly T[]): T => xs[rand(xs.length)]!;
    let fewer = 0, changes = 0;
    for (let round = 0; round < 150; round++) {
      const lines = [
        'input n = 2 in 0..6', 'input m = 3 in 0..6', 'input sel = [1, 2] in 0..6',
        'input r = {a: 1, k: 2, xs: [1, 2], q: {z: 1, w: 2}} in {a: number, k: number, xs: array of number, q: {z: number, w: number}}',
      ];
      const nums = ['n', 'm', 'r.a', 'r.k', 'r.q.z', 'r.q.w'], arrays = ['sel', 'r.xs'], records = ['r.q'], names: string[] = [], fns: string[] = [];
      const num = (): string => pick([() => pick(nums), () => `min(${pick(nums)}, 2)`, () => `(${pick(nums)} + ${pick(nums)})`, () => `(if ${pick(nums)} > 2 then ${pick(nums)} else 1)`, () => `len(${pick(arrays)})`,
        ...(fns.length ? [() => `${pick(fns)}(${pick(nums)})`] : [])])();
      for (let i = 0; i < 9; i++) {
        const name = `v${i}`;
        switch (rand(8)) {
          case 0: lines.push(`${name} = ${num()}`); nums.push(name); break;
          case 1:
            lines.push(`${name} = { z: ${num()}, w: ${num()}, xs: for x in ${pick(arrays)} do x + ${num()} }`);
            nums.push(`${name}.z`, `${name}.w`); arrays.push(`${name}.xs`); names.push(`${name}.xs`); records.push(name); break;
          case 2: lines.push(`fn ${name}(p) p + ${num()}`); fns.push(name); break;
          case 3: lines.push(`${name} = for x in ${pick(arrays)} do { z: x, w: ${num()} }`); names.push(name); break;
          case 4: lines.push(`${name} = [{ z: ${pick(records)}.z, w: ${num()} }, { z: 1, w: ${pick(records)}.w }]`); names.push(name); break;
          case 5: lines.push(`${name} = [${pick(records)}]`); names.push(name); break;
          case 6: lines.push(`${name} = for x in ${pick(arrays)} if x <= ${num()} then x * 2`); arrays.push(name); names.push(name); break;
          default: lines.push(`${name} = range(1, ${num()})`); arrays.push(name); names.push(name);
        }
      }
      const program = parse([{ id: 'b', text: lines.join('\n') }]);
      expect(program.diagnostics.filter(d => d.severity === 'error'), lines.join('\n')).toEqual([]);
      // Two sessions: `read` compares results, `unread` never evaluates an array.
      const read = createSession(program), unread = createSession(program);
      const heard = { read: new Set<string>(), unread: new Set<string>() };
      read.subscribe(c => { heard.read = new Set(c); });
      unread.subscribe(c => { heard.unread = new Set(c); });
      const state = () => {
        const fresh = createReader(program, read);
        return new Map(names.map(name => [name, JSON.stringify(fresh.get(name))]));
      };
      for (const name of names) read.get(name);
      let before = state();
      for (let step = 0; step < 6; step++) {
        heard.read = new Set(); heard.unread = new Set();
        const current = read.allInputValues().get('r') as { [k: string]: InputValue };
        const list = Array.from({ length: rand(4) }, () => rand(7));
        const edit = pick<() => [string, InputValue]>([() => ['n', rand(7)], () => ['m', rand(7)], () => ['sel', list], () => ['r', { ...current, a: rand(5) }], () => ['r', { ...current, k: rand(5) }],
          () => ['r', { ...current, xs: list }], () => ['r', { ...current, q: { ...current.q as { [k: string]: InputValue }, z: rand(5) } }]])();
        if (rand(8) === 0) { read.reset(); unread.reset(); }
        else for (const s of [read, unread]) expect(s.set(...edit)).toBeUndefined();
        const after = state();
        const allowed = loose(program, heard.unread);
        for (const name of names) {
          const where = `${name} after ${JSON.stringify(edit)} in\n${lines.join('\n')}`;
          const differs = before.get(name) !== after.get(name);
          if (differs) changes++;
          // Read: exactly the changed ones. Unread: at least those, and never more than the loose rule.
          expect(heard.read.has(name), where).toBe(differs);
          if (differs) expect(heard.unread.has(name), where).toBe(true);
          if (heard.unread.has(name)) expect(allowed.has(name), where).toBe(true);
          else if (allowed.has(name)) fewer++;
          // What the session kept is what a fresh session computes.
          expect(JSON.stringify(read.get(name)), where).toBe(after.get(name));
        }
        before = after;
      }
    }
    expect(changes).toBeGreaterThan(300);
    expect(fewer).toBeGreaterThan(100);
  });

  /** A new session with the same inputs and nothing kept, so its results don't depend on change sets. */
  function createReader(program: Program, from: Session): Session {
    const s = createSession(program);
    for (const [name, value] of from.allInputValues()) s.set(name, value);
    return s;
  }
});
