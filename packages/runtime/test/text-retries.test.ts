// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createTextRetries } from '../src/text-retries.js';
import type { View } from '../src/view.js';

const view = (html: string, readers?: View[]): View => {
  const host = document.createElement('div');
  host.innerHTML = html;
  return { el: host.firstElementChild as HTMLElement, deps: new Set(), update: () => {}, ...(readers ? { readers } : {}) };
};
const BLOCKED = '<output class="active-text-limit"></output>';
const fits = (v: View) => { for (const el of [v.el, ...v.el.querySelectorAll('*')]) el.classList.remove('active-text-limit'); };

describe('views whose text did not fit', () => {
  it('knows them by their own mark, and tables and generated bars by a mark in their rows', () => {
    const waiting = new Set<View>();
    const { note } = createTextRetries(waiting);
    const blocked = [
      view(BLOCKED),
      view('<div data-active-chart="table"><table><tbody><tr><td class="active-text-limit"></td></tr></tbody></table></div>'),
      view('<figure data-active-row-label="x"><ul class="active-bars-list"><li class="active-text-limit"></li></ul></figure>'),
    ];
    // What is marked inside these belongs to a view of its own.
    const others = [
      view('<output></output>'),
      view('<div data-active-chart="table"><p class="active-text-limit"></p></div>'),
      view('<figure data-active-chart="bars"><ul class="active-bars-list"><li class="active-text-limit"></li></ul></figure>'),
      view('<figure data-active-row-label="x"><figcaption class="active-text-limit"></figcaption></figure>'),
    ];
    for (const v of [...blocked, ...others]) note(v);
    expect([...waiting]).toEqual(blocked);
    fits(blocked[1]!);
    note(blocked[1]!);
    expect([...waiting]).toEqual([blocked[0], blocked[2]]);
  });

  it('redraws each waiting view once, also if its text still does not fit, and names their readers', () => {
    const chart = view('<figure></figure>'), title = view('<figcaption></figcaption>');
    const first = view(BLOCKED, [chart]), second = view(BLOCKED, [title, chart]), third = view(BLOCKED);
    const waiting = new Set<View>();
    const retries = createTextRetries(waiting);
    for (const v of [first, second, third]) retries.note(v);
    const drawn: View[] = [];
    const readers = retries.retry([], v => { drawn.push(v); if (v !== second) fits(v); retries.note(v); });
    expect(drawn).toEqual([first, second, third]);
    expect([...readers]).toEqual([chart, title]);
    expect([...waiting]).toEqual([second]);
  });

  it('leaves out views that the pass already drew and hidden ones, which keep waiting', () => {
    const reader = view('<figure></figure>');
    const done = view(BLOCKED, [reader]), hidden = view(BLOCKED, [reader]), open = view(BLOCKED);
    const branch = document.createElement('div');
    branch.dataset.activeWhen = 'on';
    branch.hidden = true;
    branch.append(hidden.el);
    const waiting = new Set([done, hidden, open]);
    const drawn: View[] = [];
    expect([...createTextRetries(waiting).retry([done], v => { drawn.push(v); })]).toEqual([]);
    expect(drawn).toEqual([open]);
    expect([...waiting]).toEqual([done, hidden, open]);
  });
});
