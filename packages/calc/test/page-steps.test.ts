/*
 * One page's step limit (#661): every expression has its own `maxSteps`, so a page with many heavy ones used to
 * take their sum. `withinPage` counts one render or one update together.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, pageStepsUsed, parse, withinPage, type Limits } from '../src/index.js';

const PAGE = 'the page took too many steps (limit 5000)';
const limits: Limits = { ...DEFAULT_LIMITS, maxSteps: 2000, maxPageSteps: 5000 };

function session(text: string, own = limits) {
  const program = parse([{ id: 'b', text }], own);
  expect(program.diagnostics).toEqual([]);
  return createSession(program, own);
}
const heavy = (s: ReturnType<typeof session>, i: number) => s.compile(`sum(range(1, n)) + sum(range(1, n)) + ${i}`);
const text = 'input n = 200 in 0..5000\ninput free = 1\nxs = range(1, n)\nlight = free + 1';

describe('withinPage (#661)', () => {
  it('stops the expressions of one pass together, in the order they are evaluated', () => {
    const s = session(text);
    const all = Array.from({ length: 12 }, (_, i) => heavy(s, i));
    // Outside a page each has only its own limit.
    expect(all.map(c => c.evaluate().kind)).toEqual(all.map(() => 'value'));
    const results = withinPage(limits, () => all.map(c => c.evaluate()));
    const first = results.findIndex(r => r.kind === 'error');
    expect(first).toBeGreaterThan(1);
    expect(results.slice(0, first).every(r => r.kind === 'value')).toBe(true);
    expect(results.slice(first).map(r => r.kind === 'error' && r.message)).toEqual(results.slice(first).map(() => PAGE));
    // The next pass starts again, and a small one is not touched.
    expect(withinPage(limits, () => all[11]!.evaluate())).toEqual(all[11]!.evaluate());
  });

  it("keeps an expression's own limit and its message", () => {
    const s = session(text);
    s.set('n', 5000);
    expect(withinPage(limits, () => heavy(s, 0).evaluate())).toMatchObject({ kind: 'error', message: 'the calculation took too many steps (limit 2000)' });
  });

  it('counts nested work for the page around it, and ends with it, also after an exception', () => {
    const s = session(text);
    const c = heavy(s, 0);
    withinPage(limits, () => {
      for (let i = 0; i < 20; i++) withinPage(limits, () => c.evaluate());
      expect(c.evaluate()).toMatchObject({ kind: 'error', message: PAGE });
      expect(pageStepsUsed()).toBeGreaterThan(1);
    });
    expect(pageStepsUsed()).toBe(0);
    expect(() => withinPage(limits, () => { throw new Error('host'); })).toThrow('host');
    expect(c.evaluate().kind).toBe('value');
  });

  it('never keeps an array that failed only because of the page', () => {
    const s = session(text);
    const c = heavy(s, 0);
    withinPage(limits, () => {
      for (let i = 0; i < 20; i++) c.evaluate();
      expect(s.get('xs')).toMatchObject({ kind: 'error', message: PAGE });
    });
    expect(s.get('xs')).toMatchObject({ kind: 'array' });
    // The same for a kept array refreshed by an input change during such a page.
    withinPage(limits, () => {
      for (let i = 0; i < 20; i++) c.evaluate();
      s.set('n', 3);
    });
    expect(s.get('xs')).toMatchObject({ kind: 'array', items: [1, 2, 3] });
  });

  it('never fails a definition because of the page: definitions have one budget of their own', () => {
    const s = session(text);
    const c = heavy(s, 0);
    withinPage(limits, () => {
      for (let i = 0; i < 20; i++) c.evaluate();
      s.set('free', 7);
      expect(s.get('light')).toEqual({ kind: 'value', value: 8 });
      const program = parse([{ id: 'b', text }], limits);
      expect(program.diagnostics).toEqual([]);
      expect(createSession(program, limits).get('light')).toEqual({ kind: 'value', value: 2 });
    });
  });

  it('allows ten times maxSteps, and at least 10,000,000, by default', () => {
    const spent = (own: Limits | undefined) => {
      const s = session('input n = 5000 in 0..5000', DEFAULT_LIMITS);
      const c = s.compile('sum(range(1, n))');
      return withinPage(own, () => {
        for (let i = 0; i < 4000; i++) { const r = c.evaluate(); if (r.kind === 'error') return r.message; }
        return undefined;
      });
    };
    expect(spent(undefined)).toBe('the page took too many steps (limit 10000000)');
    expect(spent({ ...DEFAULT_LIMITS, maxSteps: 50 })).toBe('the page took too many steps (limit 10000000)');
    expect(spent({ ...DEFAULT_LIMITS, maxSteps: 10_000_000 })).toBeUndefined();
  }, 30_000);

  /** How many times `text` can be evaluated in one page, up to 1,000. */
  const times = (s: ReturnType<typeof session>, text: string, own: Limits) => withinPage(own, () => {
    const c = s.compile(text);
    for (let i = 0; i < 1000; i++) if (c.evaluate().kind === 'error') return i;
    return 1000;
  });

  it('counts the work done, not what a folded constant could have cost', () => {
    // `1 + …` folds; its bound is over 10,000 steps, which still count for the expression's own limit, not for the page's.
    const own = { ...DEFAULT_LIMITS, maxPageSteps: 8000 };
    const s = session('input q = 1', own);
    expect(times(s, 'q + sum(for m in range(1, 12) do m * 2 + 1)', own)).toBe(1000);
  });

  it('counts a refused step as one: an expression that fails at once leaves the page its steps', () => {
    const s = session(text);
    s.set('n', 5000);
    const refused = s.compile('sum(range(1, n))');
    withinPage(limits, () => {
      for (let i = 0; i < 500; i++) expect(refused.evaluate()).toMatchObject({ kind: 'error', message: 'the calculation took too many steps (limit 2000)' });
      expect(s.compile('free + 1').evaluate()).toEqual({ kind: 'value', value: 2 });
    });
  });

  it('a page out of steps does not change what a document folds to', () => {
    const s = session(text);
    const c = heavy(s, 0);
    const kept = withinPage(limits, () => {
      for (let i = 0; i < 20; i++) c.evaluate();
      return createSession(parse([{ id: 'b', text: 'a = 3 * 4\ninput x = 1 in 1..a' }], limits), limits);
    });
    expect(kept.program.diagnostics).toEqual([]);
    expect(kept.compile('a').constant).toBe(12);
  });

  it('says that an assertion was not checked because of the page', () => {
    const source = Array.from({ length: 12 }, () => 'assert sum(for i in range(1, 20) do for_(i)) > 0').join('\n');
    const program = withinPage(limits, () => {
      const s = session(text);
      const c = heavy(s, 0);
      for (let i = 0; i < 20; i++) c.evaluate();
      return parse([{ id: 'b', text: `fn for_(i) sum(range(1, i))\n${source}` }], limits);
    });
    expect(program.diagnostics[0]).toMatchObject({ severity: 'warning', message: 'the assertion could not be checked within calc limits (of the whole page)' });
  });

  it('keeps an array of its own error when an input changes in a page out of steps', () => {
    const s = createSession(parse([{ id: 'b', text: 'input n = 200 in 0..5000\nxs = range(1, 3)\nbad = for i in [0, n] do xs[i]' }], limits), limits);
    const c = heavy(s, 0);
    const own = s.get('bad');
    expect(own).toMatchObject({ kind: 'error' });
    let changed: ReadonlySet<string> = new Set();
    s.subscribe(names => { changed = names; });
    withinPage(limits, () => {
      for (let i = 0; i < 20; i++) c.evaluate();
      s.set('n', 199);
      expect([...changed]).toEqual(['n', 'bad']);
      expect(s.get('bad')).toMatchObject({ message: expect.stringContaining('index 199') });
    });
  });

  it('entering a function or a block with many names costs no more than its steps', () => {
    const names = Array.from({ length: 900 }, (_, i) => `p${i}`);
    const s = createSession(parse([{ id: 'b', text: `input q = 1\nfn g(${names.join(', ')}) p0\nfn f(x) g(${names.map(() => 'x').join(', ')})\nfn b(x) { ${names.map((n, i) => `${n} = x + ${i}`).join('; ')}; p0 }` }]));
    const start = performance.now();
    expect(s.compile('sum(for i in range(1, 9000) do f(i + q) + b(i + q))').evaluate()).toEqual({ kind: 'value', value: 81_027_000 });
    // 18,000 calls took seconds when each listed its 900 names again.
    expect(performance.now() - start).toBeLessThan(1500);
  }, 30_000);
});

describe('session.batch', () => {
  const make = () => {
    const s = session('input a = 1 in 0..9\ninput b = 2 in 0..9\ninput xs = [1, 2]\nc = a + b\nys = for x in xs do x * a');
    const heard: string[][] = [];
    s.subscribe(changed => heard.push([...changed].sort()));
    return { s, heard };
  };

  it('evaluates and notifies once for several inputs', () => {
    const { s, heard } = make();
    expect(s.batch(() => {
      expect(s.set('a', 3)).toBeUndefined();
      expect(s.set('b', 4)).toBeUndefined();
      expect(s.set('xs', [5])).toBeUndefined();
      expect(s.inputValues().get('a')).toBe(3);
      expect(heard).toEqual([]);
      return 'done';
    })).toBe('done');
    expect(heard).toEqual([['a', 'b', 'c', 'xs', 'ys']]);
    expect(s.get('c')).toEqual({ kind: 'value', value: 7 });
    expect(s.get('ys')).toMatchObject({ items: [15] });
  });

  it('checks each value at once, and an action inside sees the ones before it', () => {
    const { s, heard } = make();
    s.batch(() => {
      expect(s.set('a', 10)).toBe('enter a number from 0 to 9');
      s.set('a', 3);
      expect(s.apply('{b: c + 1}')).toBeUndefined();
      s.batch(() => s.set('a', 4));
    });
    expect(s.inputValues()).toEqual(new Map([['a', 4], ['b', 6]]));
    expect(s.get('c')).toEqual({ kind: 'value', value: 10 });
    expect(heard.at(-1)).toEqual(['a', 'b', 'c', 'ys']);
  });

  it('has the steps its calls would have had one by one', () => {
    const names = Array.from({ length: 6 }, (_, i) => i);
    const s = session(names.map(i => `input n${i} = 0 in 0..5000\nd${i} = sum(range(1, n${i}))`).join('\n'));
    // Over 1,600 steps each: past `maxSteps` together.
    s.batch(() => { for (const i of names) s.set(`n${i}`, 800); });
    for (const i of names) expect(s.get(`d${i}`)).toEqual({ kind: 'value', value: 320_400 });
    // One that is over by itself still is.
    s.batch(() => { s.set('n0', 5000); s.set('n1', 3); });
    expect(s.get('d0')).toMatchObject({ kind: 'error', message: 'the calculation took too many steps (limit 2000)' });
    expect(s.get('d1')).toEqual({ kind: 'value', value: 6 });
  });

  it('ends when a listener throws', () => {
    const { s } = make();
    const stop = s.subscribe(() => { throw new Error('listener'); });
    expect(() => s.batch(() => s.set('a', 3))).toThrow('listener');
    stop();
    s.set('a', 5);
    expect(s.get('c')).toEqual({ kind: 'value', value: 7 });
  });

  it('keeps what was set when the function throws, and says nothing when nothing changed', () => {
    const { s, heard } = make();
    s.batch(() => s.set('a', 1));
    expect(heard).toEqual([]);
    expect(() => s.batch(() => { s.set('a', 5); throw new Error('host'); })).toThrow('host');
    expect(s.get('c')).toEqual({ kind: 'value', value: 7 });
    expect(heard).toHaveLength(1);
    s.set('a', 6);
    expect(heard).toHaveLength(2);
  });
});
