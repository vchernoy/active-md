// @vitest-environment jsdom
import { DEFAULT_LIMITS, createSession, pageStepsUsed, parse, withinPage } from '@vchernoy/calc';
import { describe, expect, it } from 'vitest';
import { createUnfinishedViews } from '../src/unfinished-views.js';
import type { View } from '../src/view.js';

const session = createSession(parse([{ id: 'calc-1', text: 'input n = 1' }]));
const costly = session.compile('sum(for i in range(1, 20) do i + n)', 'value');
/** Take steps until this part of the page's steps is used. */
const use = (part: number) => { while (pageStepsUsed() < part) costly.evaluate(); };
const pass = (run: () => void) => withinPage({ ...DEFAULT_LIMITS, maxPageSteps: 1000 }, run);

function page() {
  const drawn: string[] = [];
  const view = (name: string, readers?: View[], update?: () => void): View => ({
    el: document.createElement('div'), deps: new Set(), update: () => { drawn.push(name); update?.(); }, ...(readers ? { readers } : {}),
  });
  return { view, take: () => drawn.splice(0) };
}
const NONE: ReadonlySet<View> = new Set();

describe('views the step limit stopped', () => {
  it('remembers a view that used up the steps, and tries it only with more steps left than it had', () => {
    const { view, take } = page();
    let cost = 1;
    const late = view('late', undefined, () => use(cost));
    const unfinished = createUnfinishedViews([late], []);
    pass(() => { use(0.5); unfinished.draw(late); });
    expect(take()).toEqual(['late']);
    // As far into the page's steps as before: it would stop again.
    pass(() => { use(0.6); unfinished.retryRest(NONE, unfinished.draw); });
    expect(take()).toEqual([]);
    cost = 0;
    pass(() => { use(0.3); unfinished.retryRest(NONE, unfinished.draw); });
    expect(take()).toEqual(['late']);
    // It is finished now.
    pass(() => unfinished.retryRest(NONE, unfinished.draw));
    expect(take()).toEqual([]);
  });

  it('tries the views of a render that ran out in page order, until the steps are used up again', () => {
    const { view, take } = page();
    const a = view('a'), b = view('b', undefined, () => use(1)), c = view('c');
    const unfinished = createUnfinishedViews([a, b, c], [c, b, a]);
    pass(() => unfinished.retryRest(NONE, unfinished.draw));
    expect(take()).toEqual(['a', 'b']);
    pass(() => unfinished.retryRest(new Set([b]), unfinished.draw));
    expect(take()).toEqual(['c']);
  });

  it('forgets nothing when a view throws', () => {
    const { view, take } = page();
    let broken = true;
    const a = view('a', undefined, () => { if (broken) throw new Error('no'); });
    const unfinished = createUnfinishedViews([a], [a]);
    expect(() => pass(() => unfinished.retryRest(NONE, unfinished.draw))).toThrow('no');
    broken = false;
    pass(() => unfinished.retryRest(NONE, unfinished.draw));
    expect(take()).toEqual(['a', 'a']);
  });

  it('leaves a hidden view for later', () => {
    const { view, take } = page();
    const a = view('a');
    const branch = document.createElement('div');
    branch.dataset.activeWhen = 'on';
    branch.hidden = true;
    branch.append(a.el);
    const unfinished = createUnfinishedViews([a], [a]);
    pass(() => unfinished.retryRest(NONE, unfinished.draw));
    expect(take()).toEqual([]);
    branch.hidden = false;
    pass(() => unfinished.retryRest(NONE, unfinished.draw));
    expect(take()).toEqual(['a']);
  });
});

describe('live labels', () => {
  it('tries before a pass only the labels of the charts it draws, and says what is done', () => {
    const { view, take } = page();
    const chart = view('chart'), other = view('other chart');
    const label = view('label', [chart]), otherLabel = view('other label', [other]), plain = view('plain');
    const unfinished = createUnfinishedViews([label, otherLabel, plain, chart, other], [label, otherLabel, plain]);
    pass(() => {
      const done = unfinished.retryLabels([chart], unfinished.draw);
      expect(take()).toEqual(['label']);
      expect([...done]).toEqual([chart, label]);
      unfinished.retryRest(done, unfinished.draw);
    });
    // The other label is drawn after the pass, and then the chart that it names.
    expect(take()).toEqual(['other label', 'plain', 'other chart']);
  });

  it('still holds back a chart that stopped, after its label is finished', () => {
    const { view, take } = page();
    let cost = 1;
    const chart = view('chart', undefined, () => use(cost)), label = view('label', [chart]);
    const unfinished = createUnfinishedViews([label, chart], [label]);
    pass(() => { use(0.5); unfinished.draw(chart); });
    cost = 0;
    take();
    pass(() => { use(0.6); unfinished.retryRest(NONE, unfinished.draw); });
    expect(take()).toEqual(['label']);
    pass(() => unfinished.retryRest(NONE, unfinished.draw));
    expect(take()).toEqual(['chart']);
  });

  it('leaves a label that changed itself to the pass', () => {
    const { view, take } = page();
    const chart = view('chart'), label = view('label', [chart]);
    const unfinished = createUnfinishedViews([label, chart], [label]);
    pass(() => { expect([...unfinished.retryLabels([label, chart], unfinished.draw)]).toEqual([label, chart]); });
    expect(take()).toEqual([]);
  });

  it('does not try a label again that it skipped for want of steps', () => {
    const { view, take } = page();
    const chart = view('chart'), label = view('label', [chart]);
    const unfinished = createUnfinishedViews([label, chart], [label]);
    pass(() => {
      use(1);
      expect([...unfinished.retryLabels([chart], unfinished.draw)]).toEqual([chart, label]);
    });
    expect(take()).toEqual([]);
    pass(() => unfinished.retryRest(NONE, unfinished.draw));
    expect(take()).toEqual(['label', 'chart']);
  });
});
