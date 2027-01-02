// @vitest-environment jsdom
import { DEFAULT_LIMITS, createSession, pageStepsUsed, parse, withinPage } from '@vchernoy/calc';
import { StringOutput } from '@vchernoy/remark-active/generator';
import { describe, expect, it } from 'vitest';
import { createViewRefresh, type RefreshContext } from '../src/view-refresh.js';
import type { View } from '../src/view.js';

const context = (unfinished = false): RefreshContext => ({ textOutput: new StringOutput(), textRetries: new Set(), unfinished });
const names = (...list: string[]) => new Set(list);

/** Views that only write down when they are drawn. */
function page() {
  const drawn: string[] = [];
  const view = (name: string, deps: string[], options: { parent?: HTMLElement; draw?: () => void } = {}): View => {
    const el = document.createElement('div');
    options.parent?.append(el);
    return { el, deps: names(...deps), update: () => { drawn.push(name); options.draw?.(); } };
  };
  return { view, take: () => drawn.splice(0) };
}

describe('which views a change redraws', () => {
  it('redraws the readers of the changed names, in page order', () => {
    const { view, take } = page();
    const refresh = createViewRefresh([view('a', ['x']), view('b', ['y']), view('c', ['x', 'y'])], [], context());
    refresh(names('x'), false);
    expect(take()).toEqual(['a', 'c']);
    refresh(names(), false);
    expect(take()).toEqual([]);
  });

  it('draws the controls first, once at the start even without a change', () => {
    const { view, take } = page();
    const refresh = createViewRefresh([view('text', ['x'])], [view('control', ['x'])], context());
    refresh(names(), true);
    expect(take()).toEqual(['control']);
    refresh(names('x'), false);
    expect(take()).toEqual(['control', 'text']);
  });

  it('leaves a hidden view alone and draws it when it appears', () => {
    const { view, take } = page();
    const branch = document.createElement('div');
    branch.dataset.activeWhen = 'on';
    branch.hidden = true;
    const refresh = createViewRefresh([view('inside', ['x'], { parent: branch })], [], context());
    refresh(names('x'), false);
    expect(take()).toEqual([]);
    branch.hidden = false;
    refresh(names('other'), false);
    expect(take()).toEqual(['inside']);
  });
});

describe('views an earlier pass could not finish', () => {
  const limits = { ...DEFAULT_LIMITS, maxPageSteps: 1000 };
  const session = createSession(parse([{ id: 'calc-1', text: 'input n = 1' }]));
  const costly = session.compile('sum(range(1, 2000))', 'value');
  const useUp = () => { while (pageStepsUsed() < 1) costly.evaluate(); };

  it('tries them again after the changed views, when there are steps left', () => {
    const { view, take } = page();
    let expensive = true;
    const refresh = createViewRefresh([view('late', []), view('first', ['x'], { draw: () => { if (expensive) useUp(); } })], [], context(true));
    withinPage(limits, () => refresh(names('x'), false));
    expect(take()).toEqual(['first']);
    expensive = false;
    withinPage(limits, () => refresh(names('x'), false));
    expect(take()).toEqual(['first', 'late']);
    // Both are finished now.
    withinPage(limits, () => refresh(names(), false));
    expect(take()).toEqual([]);
  });

  it('leaves them alone at the start, which only shows what the render did not', () => {
    const { view, take } = page();
    const chart = view('chart', []);
    const refresh = createViewRefresh([{ ...view('label', []), readers: [chart] }, chart], [view('control', [])], context(true));
    withinPage(limits, () => refresh(names(), true));
    expect(take()).toEqual(['control']);
    withinPage(limits, () => refresh(names(), false));
    expect(take()).toEqual(['label', 'chart']);
  });

  it('draws a chart named by a live label once, after the label', () => {
    const { view, take } = page();
    const chart = view('chart', ['x']);
    const label = { ...view('label', []), readers: [chart] };
    const refresh = createViewRefresh([label, chart], [], context(true));
    withinPage(limits, () => refresh(names('x'), false));
    expect(take()).toEqual(['label', 'chart']);
  });
});

it('tries a text that did not fit again when another one gives its space back', () => {
  const { view, take } = page();
  const ctx = context();
  const long = view('long', ['x']);
  let text = 'x'.repeat(200 * 1024);
  long.update = () => { ctx.textOutput.accept({ kind: 'string', value: text }, long.el); };
  const blocked = view('blocked', ['y']);
  blocked.el.className = 'active-text-limit';
  const refresh = createViewRefresh([long, blocked], [], ctx);
  refresh(names('x'), false);
  expect(take()).toEqual([]);
  text = 'short';
  refresh(names('x'), false);
  expect(take()).toEqual(['blocked']);
});

describe('the budget for text', () => {
  /** Views that show a text of the given size, as the value views do. */
  const texts = (ctx: RefreshContext, sizes: Record<string, number>) => {
    const { view, take } = page();
    const text = (name: string, deps: string[]): View => {
      const v = view(name, deps, { draw: () => {
        const result = ctx.textOutput.accept({ kind: 'string', value: 'x'.repeat(sizes[name]! * 1024) }, v.el);
        v.el.classList.toggle('active-text-limit', result.kind === 'error');
      } });
      return v;
    };
    return { text, take };
  };

  it('tries a text that stopped fitting again, until it fits', () => {
    const ctx = context(), sizes = { long: 200, other: 10 };
    const { text, take } = texts(ctx, sizes);
    const long = text('long', ['x']), other = text('other', ['y']);
    const refresh = createViewRefresh([long, other], [], ctx);
    refresh(names('x', 'y'), false);
    sizes.other = 100;
    refresh(names('y'), false);
    take();
    expect(other.el.className).toBe('active-text-limit');
    sizes.long = 50;
    refresh(names('x'), false);
    expect(take()).toEqual(['long', 'other']);
    expect(other.el.className).toBe('');
    sizes.long = 10;
    refresh(names('x'), false);
    expect(take()).toEqual(['long']);
  });

  it('does not try a text twice in one pass', () => {
    const ctx = context(), sizes = { long: 200, other: 10 };
    const { text, take } = texts(ctx, sizes);
    const long = text('long', ['x']), other = text('other', ['x']);
    const refresh = createViewRefresh([long, other], [], ctx);
    refresh(names('x'), false);
    take();
    Object.assign(sizes, { long: 150, other: 200 });
    refresh(names('x'), false);
    expect(take()).toEqual(['long', 'other']);
    expect(other.el.className).toBe('active-text-limit');
  });

  it('lets two texts exchange their sizes, whichever is drawn first', () => {
    const ctx = context(), sizes = { a: 200, b: 10 };
    const { text } = texts(ctx, sizes);
    const a = text('a', ['x']), b = text('b', ['x']);
    const refresh = createViewRefresh([a, b], [], ctx);
    refresh(names('x'), false);
    for (const [first, second] of [[10, 200], [200, 10]] as const) {
      Object.assign(sizes, { a: first, b: second });
      refresh(names('x'), false);
      expect([a.el.className, b.el.className]).toEqual(['', '']);
      expect(ctx.textOutput.retainedBytes).toBe(210 * 1024);
    }
  });

  it('gives back the text of a view that the step limit stopped, before it is tried again', () => {
    const ctx = context(true), sizes = { a: 200 };
    const { text, take } = texts(ctx, sizes);
    const a = text('a', []);
    // What the page's render showed.
    a.update();
    const refresh = createViewRefresh([a], [], ctx);
    refresh(names(), false);
    expect(take()).toEqual(['a', 'a']);
    expect(a.el.className).toBe('');
    expect(ctx.textOutput.retainedBytes).toBe(200 * 1024);
  });
});
