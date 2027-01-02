import { describe, expect, it } from 'vitest';
import { createChecks, hasCheck, hasIndex } from '../src/length-checks.js';
import { MAYBE_NEVER, PICKED, SOMETIMES } from '../src/length-deps.js';
import { LengthReports } from '../src/length-reports.js';
import { Env, type Place } from '../src/length-scope.js';
import { num, point, type Len, type Num } from '../src/length-values.js';
import { Work } from '../src/length-work.js';
import type { Expr, ExprOf } from '../src/types.js';
import { written } from './expression-helpers.js';

const work = new Work(1_000);
const on = (...names: string[]): ReadonlySet<string> => new Set(names);
const at = (...guards: string[]): Place => ({ env: Env.of([], work), guards: on(...guards), depth: 0, fns: new Set() });
const DOC = 'input k = 1 in 0..1\nxs = [1, 2]\nys = [1, 2]\nfn first(a) a[0]\nfn plain(a) a + 1\nfn avg(a) mean(a)\nfn through(a) first(a)\n';
const expression = (text: string): Expr => written(`${DOC}v = ${text}`).of('v');
const len = (min: number, max: number, more: Partial<Len> = {}): Len => ({ min, max, exact: true, deps: on('n'), ...more });
const exact = (lo: number, hi: number, ...deps: string[]): Num => num(lo, hi, { int: true, exact: true, deps: on(...deps) });

/** What a check of `xs[…]` reports and answers. The analysis around it knows numbers only. */
function index(l: Len, i: Num, place = at(), text = 'xs[k]', which: 'indexes' | 'nothing' = 'indexes') {
  const reports = new LengthReports();
  const inside = createChecks(which === 'nothing' ? undefined : which, reports, e => (e.kind === 'num' ? point(e.value) : undefined), work).index(expression(text) as ExprOf<'index'>, l, i, place);
  return { inside, found: reports.diagnostics.map(d => `${d.severity}: ${/^(?:\S+|the index \S+|this index) (is always outside|can be outside|never reads)/.exec(d.message.replace('xs[len(xs) - 1]', 'xs[…]'))?.[1]}`) };
}

describe('the check of an index', () => {
  it('says nothing when it is always inside', () => {
    expect(index(len(3, 5), exact(0, 2))).toEqual({ inside: true, found: [] });
  });

  it('is an error when it is always outside, or never whole', () => {
    for (const i of [exact(5, 9), exact(-3, -1), num(5, 9)]) expect(index(len(3, 5), i)).toEqual({ inside: false, found: ['error: is always outside'] });
    expect(index(len(3, 5), point(0.5))).toEqual({ inside: true, found: ['error: never reads'] });
  });

  it('is a warning when it may never run, whatever guards it', () => {
    expect(index(len(3, 5), exact(5, 9), at(SOMETIMES, MAYBE_NEVER, 'k')).found).toEqual(['warning: is always outside']);
    expect(index(len(3, 5), exact(5, 9), at(SOMETIMES, 'k')).found).toEqual(['error: is always outside']);
  });

  it('is a warning when it is outside for some inputs', () => {
    expect(index(len(3, 5), exact(0, 3, 'i')).found).toEqual(['warning: can be outside']);
    expect(index(len(0, 5), exact(0, 0)).found).toEqual(['warning: can be outside']);
  });

  it('says nothing of that when the inputs may not reach it, or a condition reads what it reads', () => {
    for (const [l, i, place] of [
      [len(3, 5), num(0, 3), at()], [len(3, 5, { exact: false }), exact(0, 3, 'i'), at()], [len(3, 5), exact(0, 3, 'n'), at()],
      [len(3, 5), exact(0, 3, 'i'), at('i')], [len(3, 5), exact(0, 3, 'i'), at('n')], [len(3, 5), exact(0, 3, 'i'), at('k')], [len(3, 5), exact(0, 3, 'i'), at('xs')],
    ] as const) expect(index(l, i, place).found).toEqual([]);
    expect(index(len(3, 5), exact(0, 3, 'i'), at('another')).found).toEqual(['warning: can be outside']);
  });

  it('follows an index from the end by the length alone', () => {
    expect(index(len(0, 5), num(-1, 4, { deps: on('n') }), at(), 'xs[len(xs) - 1]').found).toEqual(['warning: can be outside']);
    expect(index(len(1, 5), num(0, 4, { deps: on('n') }), at(), 'xs[len(xs) - 1]').found).toEqual([]);
    expect(index(len(0, 5), num(-1, 4, { deps: on('n') }), at('n'), 'xs[len(xs) - 1]').found).toEqual([]);
    expect(index(len(0, 5), num(-1, 4, { deps: on('n') }), at(), 'ys[len(xs) - 1]').found).toEqual([]);
  });

  it('says nothing for a length that is not declared, or when nothing is asked, and answers all the same', () => {
    expect(index(len(0, 256, { loose: true }), exact(300, 300))).toEqual({ inside: false, found: [] });
    expect(index(len(3, 5), exact(5, 9), at(), 'xs[k]', 'nothing')).toEqual({ inside: false, found: [] });
    expect(index(len(3, 5), exact(0, 2), at(), 'xs[k]', 'nothing')).toEqual({ inside: true, found: [] });
  });
});

describe('the check of an array that a function needs an element of', () => {
  const empty = (l: Len, place = at(), which: 'indexes' | 'all' = 'all'): string[] => {
    const reports = new LengthReports();
    createChecks(which, reports, () => undefined, work).empty(expression('mean(xs)') as ExprOf<'call'>, l, place);
    return reports.diagnostics.map(d => `${d.severity}: ${d.message.split(';')[0]}`);
  };

  it('is a warning when it is empty, always or for some inputs', () => {
    expect(empty(len(0, 0))).toEqual(['warning: xs is always empty']);
    expect(empty(len(0, 0, { exact: false }))).toEqual(['warning: xs is always empty']);
    expect(empty(len(0, 5))).toEqual(['warning: xs can be empty']);
  });

  it('says nothing when it can\'t be, when that is not certain, or under any condition', () => {
    for (const l of [len(1, 5), len(0, 5, { exact: false }), len(0, 5, { loose: true }), len(0, 5, { deps: on(PICKED) })]) expect(empty(l)).toEqual([]);
    expect(empty(len(0, 0), at(SOMETIMES))).toEqual([]);
    expect(empty(len(0, 0), at(), 'indexes')).toEqual([]);
  });
});

describe('what has something to check', () => {
  it('is an index, also in an array or a function that is read', () => {
    for (const text of ['xs[0]', '1 + xs[k]', 'first(xs)', 'through(xs)', '{ a = xs[0]; 1 }', 'sum(for x in xs if xs[0] > 1 then x)']) expect([hasIndex(expression(text)), hasCheck(expression(text))], text).toEqual([true, true]);
    for (const text of ['sum(xs)', 'plain(k)', 'max(k, 2)', 'len(xs)']) expect([hasIndex(expression(text)), hasCheck(expression(text))], text).toEqual([false, false]);
  });

  it('is the mean, min or max of an array only when empty arrays are checked', () => {
    for (const text of ['mean(xs)', 'min(xs)', '1 + max(ys)', 'avg(xs)']) expect([hasIndex(expression(text)), hasCheck(expression(text))], text).toEqual([false, true]);
  });
});

it('has nothing to check in any of many arrays', () => {
  const { span } = expression('1');
  // Made here, because `parse` has asked for its own expressions before, and the answers are remembered.
  expect(Array.from({ length: 300 }, (): Expr => ({ kind: 'array', items: [], span })).some(hasCheck)).toBe(false);
});

describe('the problems found', () => {
  const span = (start: number) => ({ block: 'b', start, end: start + 1, line: 1, column: start + 1 });
  const inCall: Place = { ...at(), site: { span: span(50), fn: '@0:lib::avg', callee: 'cheap.avg' }, owner: 'v' };

  it('are each reported once, in order, with the name they belong to', () => {
    const reports = new LengthReports();
    reports.add('index', 'warning', 'first', span(1), at());
    reports.add('index', 'warning', 'second', span(2), { ...at(), owner: 'v' });
    reports.add('index', 'warning', 'first', span(1), at());
    expect(reports.diagnostics).toEqual([{ severity: 'warning', message: 'first', span: span(1) }, { severity: 'warning', message: 'second', span: span(2), name: 'v' }]);
  });

  it('become errors when they are found again where they always happen, and never warnings', () => {
    const reports = new LengthReports();
    for (const severity of ['warning', 'error', 'warning'] as const) reports.add('index', severity, 'outside', span(1), at());
    expect(reports.diagnostics).toMatchObject([{ severity: 'error' }]);
  });

  it('are reported at the outermost call that causes them, unless they are there without it', () => {
    const reports = new LengthReports();
    reports.add('index', 'warning', 'outside', span(1), inCall);
    expect(reports.diagnostics).toEqual([{ severity: 'warning', message: 'in cheap.avg(…): outside', span: span(50), name: 'v' }]);
    // The same function, as its module writes it.
    reports.add('index', 'warning', 'outside', span(1), { ...inCall, site: { ...inCall.site!, callee: 'avg' } });
    expect(reports.diagnostics).toHaveLength(1);
    reports.add('index', 'warning', 'other', span(2), at());
    reports.add('index', 'error', 'another text for it', span(2), inCall);
    expect(reports.diagnostics.slice(1)).toEqual([{ severity: 'error', message: 'other', span: span(2) }]);
    // Another check at that place is another problem.
    reports.add('empty', 'warning', 'empty', span(2), inCall);
    expect(reports.diagnostics).toHaveLength(3);
  });
});
