// @vitest-environment jsdom
import { renderActive } from '@vchernoy/remark-active';
import { describe, expect, it } from 'vitest';
import { mount } from '../src/index.js';

function setup(md: string) {
  const host = document.createElement('div');
  host.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  document.body.append(host);
  mount(host, { locale: 'en-US' });
  const set = (name: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(`input[data-active-input="${name}"]`)!;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const rows = () => [...host.querySelectorAll<HTMLElement>('.active-bars-list > li')];
  const texts = () => rows().filter(li => !li.hidden).map(li => li.textContent);
  const rects = () => rows().map(li => [...li.querySelectorAll('rect')].map(r => `${r.getAttribute('class')!.replace('active-chart-bar ', '').replace('active-chart-segment ', '')}:${r.getAttribute('x')}+${r.getAttribute('width')}`));
  return { host, set, rows, texts, rects };
}

const calc = '```calc\ninput a = 70 in -200..200\ninput fee = 1 in 0..1\ninput on = 1 in 0..1\n```\n\n:edit{input=a}\n:edit{input=fee}\n:edit{input=on}\n\n';
const STACKED = ':::bars[Money]{format=int}\n::bar[10 years]\n::segment[Contributed]{value=a color=1}\n::segment[Growth]{value=45 color=2}\n::segment[Lost to fees]{value=12 color=6 show="fee > 0"}\n::bar[20 years]{show=on}\n::segment[Contributed]{value=140}\n::segment[Growth]{value=120}\n::segment[Lost to fees]{value=30 show="fee > 0"}\n:::\n';

it('updates segments, totals and the text alternative live', () => {
  const { set, texts, rects } = setup(calc + STACKED);
  expect(texts()).toEqual(['10 years: Contributed 70, Growth 45, Lost to fees 12; total 127', '20 years: Contributed 140, Growth 120, Lost to fees 30; total 290']);
  set('a', '160');
  expect(texts()[0]).toBe('10 years: Contributed 160, Growth 45, Lost to fees 12; total 217');
  // The scale follows the tallest stack, now 290 still.
  expect(rects()[0]).toEqual(['active-chart-c1:0+0.5517', 'active-chart-c2:0.5517+0.1552', 'active-chart-c6:0.7069+0.0414']);
});

it('draws nothing in a generated bar whose segments are all hidden, as on the server (#665)', () => {
  const page = (n: number) => `\`\`\`calc\ninput a = ${n} in 0..3\nrows = [{ i: 1, v: 2 }, { i: 2, v: 3 }]\n\`\`\`\n\n:edit{input=a}\n\n:::bars[B]{rows=rows limit=2}\n::bar[{{row.i}}]\n::segment[P]{value="row.v + a" show="row.i > a"}\n:::`;
  const tracks = (host: HTMLElement) => [...host.querySelectorAll('.active-bar-track')].map(track => track.innerHTML);
  const { host, set } = setup(page(0));
  expect(tracks(host).map(html => html.includes('<svg'))).toEqual([true, true]);
  set('a', '1');
  expect(tracks(host)[0]).toBe('');
  expect(tracks(host).map(html => html.includes('<svg'))).toEqual(tracks(setup(page(1)).host).map(html => html.includes('<svg')));
  const fresh = document.createElement('div');
  fresh.innerHTML = renderActive(page(1), { locale: 'en-US' }).html;
  expect(tracks(fresh)[0]).toBe('');
});

it('toggles a segment with show=: drawing, legend and text', () => {
  const { host, set, texts, rects } = setup(calc + STACKED);
  const key = () => [...host.querySelectorAll<HTMLElement>('.active-bars-key li')].map(li => li.hidden);
  set('fee', '0');
  expect(texts()).toEqual(['10 years: Contributed 70, Growth 45; total 115', '20 years: Contributed 140, Growth 120; total 260']);
  expect(rects().map(r => r.length)).toEqual([2, 2]);
  expect(key()).toEqual([false, false, true]);
  set('fee', '1');
  expect(rects().map(r => r.length)).toEqual([3, 3]);
  expect(key()).toEqual([false, false, false]);
});

it('toggles a whole stacked bar and rescales the rest', () => {
  const { set, rows, rects } = setup(calc + STACKED);
  set('on', '0');
  expect(rows().map(li => li.hidden)).toEqual([false, true]);
  expect(rects()[1]).toEqual([]);
  expect(rects()[0]!.at(-1)).toBe('active-chart-c6:0.9055+0.0945');
  set('on', '1');
  expect(rows().map(li => li.hidden)).toEqual([false, false]);
  expect(rects()[1]).toHaveLength(3);
});

it('stacks a negative segment below zero, and redraws what the server drew', () => {
  const md = calc + STACKED;
  const server = document.createElement('div');
  server.innerHTML = renderActive(md.replace('a = 70', 'a = -50'), { locale: 'en-US' }).html;
  const { host, set, rects } = setup(md);
  set('a', '-50');
  expect(rects()[0]![0]).toMatch(/^active-chart-c1:0\+0\.147/);
  expect(host.querySelectorAll('line.active-bar-zero')).toHaveLength(2);
  const svg = (root: Element) => [...root.querySelectorAll('.active-bar-track')].map(t => t.innerHTML.replace(/ xmlns="[^"]*"/g, ''));
  expect(svg(host)).toEqual(svg(server));
  expect(host.querySelector('.active-chart-share')!.textContent).toBe('7');
});

it('shows a percent error at the bar until it is fixed', () => {
  const md = calc + ':::bars[P]{stack=percent}\n::bar[A]\n::segment[X]{value=a}\n::segment[Y]{value=10}\n:::\n';
  const { host, set, rects } = setup(md);
  expect(rects()[0]).toEqual(['active-chart-c1:0+0.875', 'active-chart-c2:0.875+0.125']);
  set('a', '-1');
  const share = host.querySelector('.active-chart-share')!;
  expect(share.textContent).toBe('⚠ X: stack=percent needs values of 0 or more (got -1)');
  expect(share.classList.contains('active-error')).toBe(true);
  expect(host.querySelector('rect')).toBeNull();
  set('a', '30');
  expect(rects()[0]).toEqual(['active-chart-c1:0+0.75', 'active-chart-c2:0.75+0.25']);
  expect(host.querySelector('.active-error')).toBeNull();
});

it('toggles plain bars with show=, and draws vertical columns', () => {
  const md = calc + ':::bars[V]{direction=up}\n::bar[A]{value=a}\n::bar[B]{value=140 show=on}\n:::\n';
  const { host, set, rows } = setup(md);
  const heights = () => rows().map(li => li.querySelector('rect')?.getAttribute('height') ?? null);
  expect(heights()).toEqual(['0.5', '1']);
  set('on', '0');
  expect(rows().map(li => li.hidden)).toEqual([false, true]);
  expect(heights()).toEqual(['1', null]);
  expect(rows()[1]!.querySelector('.active-chart-share')!.textContent).toBe('');
  set('a', '-70');
  expect(host.querySelector('rect')!.getAttribute('y')).toBe('0');
  expect(host.querySelector('line')!.getAttribute('y1')).toBe('0');
});

it('keeps an item shown when its show= fails, and says so', () => {
  const md = calc + ':::bars[S]\n::bar[A]{value=10 show="1 / a"}\n:::\n\n:::bars[T]\n::bar[A]\n::segment[X]{value=1 show="1 / a"}\n:::\n\n:::pie[P]\n::slice[S]{value=1 show="1 / a"}\n::slice[T]{value=1}\n:::\n';
  const { host, set } = setup(md);
  set('a', '0');
  const errors = [...host.querySelectorAll('.active-error')].map(e => e.textContent);
  expect(errors).toEqual(['⚠ show: division by zero', '⚠ X: show: division by zero', '⚠ show: division by zero']);
  expect(host.querySelectorAll('li[hidden]')).toHaveLength(0);
  expect(host.querySelectorAll('.active-bars rect')).toHaveLength(2);
  set('a', '5');
  expect(host.querySelector('.active-error')).toBeNull();
});

it('toggles pie slices with show=', () => {
  const md = calc + ':::pie[P]{labels=both}\n::slice[A]{value=1}\n::slice[B]{value=3 show=on}\n:::\n';
  const { host, set } = setup(md);
  const legend = () => [...host.querySelectorAll<HTMLElement>('.active-pie li')].map(li => [li.hidden, li.querySelector('.active-chart-share')!.textContent]);
  expect(legend()).toEqual([[false, '1 (25%)'], [false, '3 (75%)']]);
  set('on', '0');
  expect(legend()).toEqual([[false, '1 (100%)'], [true, '']]);
  expect(host.querySelector('.active-pie circle')).not.toBeNull();
  set('on', '1');
  expect(host.querySelectorAll('.active-pie path')).toHaveLength(2);
});

it('reports an invalid show= from a hidden when branch once it is revealed (#366 review)', () => {
  const md = '```calc\ninput open = 0 in 0..1\n```\n\n:edit{input=open}\n\n:::::when[open]\n::::bars[Plain]\n::bar[A]{value=1 show=missingName}\n::bar[B]{value=2}\n::::\n\n::::bars[Stacked]\n::bar[X]\n::segment[P]{value=1 show=missingName}\n::segment[Q]{value=2}\n::::\n\n::::pie[Pie]\n::slice[S]{value=1 show=missingName}\n::slice[T]{value=1}\n::::\n:::::\n';
  const { host, set } = setup(md);
  // The server kept each expression, so the runtime can report it.
  expect(host.querySelectorAll('[data-active-show="missingName"]')).toHaveLength(3);
  set('open', '1');
  const plain = host.querySelectorAll<HTMLElement>('.active-bars-list')[0]!.querySelectorAll<HTMLElement>(':scope > li');
  expect(plain[0]!.hidden).toBe(false);
  expect(plain[0]!.textContent).toContain('⚠ show:');
  const stackedBar = host.querySelectorAll<HTMLElement>('.active-bars-list')[1]!.querySelector<HTMLElement>(':scope > li')!;
  expect(stackedBar.hidden).toBe(false);
  expect(stackedBar.textContent).toMatch(/⚠ P: show: unknown/);
  const slice = host.querySelectorAll<HTMLElement>('[data-active-show="missingName"]')[2]!;
  expect(slice.hidden).toBe(false);
  expect(slice.textContent).toContain('⚠ show:');
});

describe('all-hidden charts, huge totals and scrollers (#372)', () => {
  const toggles = '```calc\ninput p = 1 in 0..1\ninput q = 1 in 0..1\n```\n\n:edit{input=p}\n:edit{input=q}\n\n';
  const charts = ':::pie[Pie]\n::slice[A]{value=1 show=p}\n::slice[B]{value=2 show=q}\n:::\n\n'
    + ':::bars[Plain]{direction=up}\n::bar[A]{value=1 show=p}\n::bar[B]{value=2 show=q}\n:::\n\n'
    + ':::bars[Stacked]\n::bar[A]\n::segment[X]{value=1 show=p}\n::segment[Y]{value=2 show=p}\n::bar[B]\n::segment[X]{value=3 show=q}\n::segment[Y]{value=4 show=q}\n:::\n';
  const md = toggles + charts;
  // The live page and a fresh server render of the same values must match: the SVG namespace aside, and the values the
  // server wrote for its own drawing, which the runtime doesn't update.
  const figures = (root: Element) => [...root.querySelectorAll('figure')].map(f => f.outerHTML.replace(/ xmlns="[^"]*"| data-active-(?:bar-values|pie-shares)="[^"]*"/g, ''));
  const server = (p: number, q: number) => {
    const el = document.createElement('div');
    el.innerHTML = renderActive(md.replace('p = 1', `p = ${p}`).replace('q = 1', `q = ${q}`), { locale: 'en-US' }).html;
    return figures(el);
  };
  const statuses = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('figure > .active-chart-status')].map(s => (s.hidden ? '' : s.textContent));

  it('switches every chart to a neutral status when all its items are hidden, and back, as the server renders it', () => {
    const { host, set } = setup(md);
    expect(statuses(host)).toEqual(['', '', '']);
    set('p', '0');
    // Stacked bar A has both segments hidden: the row goes, not "A: ; total".
    const stacked = host.querySelectorAll('.active-bars-list')[1]!;
    expect([...stacked.querySelectorAll<HTMLElement>(':scope > li')].map(li => li.hidden)).toEqual([true, false]);
    expect(figures(host)).toEqual(server(0, 1));
    set('q', '0');
    expect(statuses(host)).toEqual(['Nothing to show.', 'Nothing to show.', 'Nothing to show.']);
    expect([...host.querySelectorAll<HTMLElement>('.active-bars-list')].map(l => l.hidden)).toEqual([true, true]);
    expect(host.querySelector('.active-bars svg rect, .active-pie svg *')).toBeNull();
    expect(figures(host)).toEqual(server(0, 0));
    set('p', '1');
    expect(statuses(host)).toEqual(['', '', '']);
    expect(figures(host)).toEqual(server(1, 0));
    set('q', '1');
    expect(figures(host)).toEqual(server(1, 1));
  });

  it('hides a stacked bar whose last shown segment is toggled off, then shows it again', () => {
    const { host, set } = setup(md);
    const a = host.querySelectorAll('.active-bars-list')[1]!.querySelector<HTMLElement>(':scope > li')!;
    expect(a.textContent).toBe('A: X 1, Y 2; total 3');
    set('p', '0');
    expect(a.hidden).toBe(true);
    set('p', '1');
    expect(a.hidden).toBe(false);
    expect(a.textContent).toBe('A: X 1, Y 2; total 3');
    expect(a.querySelectorAll('rect')).toHaveLength(2);
  });

  it('leaves out a total too large for a number, live and on the server alike', () => {
    const md = '```calc\ninput big = 1 in 0..1\nv = if big then 1e308 else 1\n```\n\n:edit{input=big}\n\n:::bars[S]\n::bar[A]\n::segment[X]{value=v}\n::segment[Y]{value=v}\n:::\n';
    const { host, set } = setup(md.replace('big = 1', 'big = 0'));
    const li = host.querySelector<HTMLElement>('.active-bars-list > li')!;
    expect(li.textContent).toBe('A: X 1, Y 1; total 2');
    set('big', '1');
    const prefix = li.querySelector<HTMLElement>('.active-chart-share')!.previousElementSibling as HTMLElement;
    expect(li.querySelector('.active-chart-share')!.textContent).toBe('');
    expect(prefix.hidden).toBe(true);
    expect(li.querySelectorAll('rect')).toHaveLength(2);
    const fresh = document.createElement('div');
    fresh.innerHTML = renderActive(md, { locale: 'en-US' }).html;
    expect(figures(host)).toEqual(figures(fresh));
    set('big', '0');
    expect(prefix.hidden).toBe(false);
    expect(li.textContent).toBe('A: X 1, Y 1; total 2');
  });

  it('makes an overflowing flow or row of columns a tab stop, and only while it overflows', () => {
    const observers: { callback: () => void; disconnected: boolean }[] = [];
    const original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      record: { callback: () => void; disconnected: boolean };
      constructor(callback: () => void) { this.record = { callback, disconnected: false }; observers.push(this.record); }
      observe() {}
      unobserve() {}
      disconnect() { this.record.disconnected = true; }
    } as unknown as typeof ResizeObserver;
    try {
      const html = renderActive(':::bars[V]{direction=up}\n::bar[A]{value=1}\n:::\n\n:::bars[H]\n::bar[A]{value=1}\n:::\n\n:::flow[F]\n::node[A]{id=a}\n:::\n', { locale: 'en-US' }).html;
      const host = document.createElement('div');
      host.innerHTML = html;
      document.body.append(host);
      const columns = host.querySelector<HTMLElement>('.active-bars-up .active-bars-list')!;
      const rows = host.querySelectorAll<HTMLElement>('.active-bars-list')[1]!;
      const flow = host.querySelector<HTMLElement>('.active-flow-scroll')!;
      let wide = true;
      for (const el of [columns, rows, flow]) {
        Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => 300 });
        Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => (wide ? 900 : 300) });
      }
      const m = mount(host, { locale: 'en-US' });
      expect([columns.getAttribute('tabindex'), flow.getAttribute('tabindex')]).toEqual(['0', '0']);
      // Horizontal rows never scroll sideways; they aren't watched.
      expect(rows.hasAttribute('tabindex')).toBe(false);
      expect([flow.getAttribute('role'), flow.getAttribute('aria-label')]).toEqual(['group', 'Scrollable flowchart: F']);
      expect(columns.getAttribute('aria-label')).toBe('Bar chart: V');
      wide = false;
      observers.forEach(o => o.callback());
      expect([columns.hasAttribute('tabindex'), flow.hasAttribute('tabindex'), flow.hasAttribute('role'), flow.hasAttribute('aria-label')]).toEqual([false, false, false, false]);
      wide = true;
      observers.forEach(o => o.callback());
      expect(flow.tabIndex).toBe(0);
      m.destroy();
      expect(observers.every(o => o.disconnected)).toBe(true);
      expect([columns.hasAttribute('tabindex'), flow.hasAttribute('tabindex'), flow.hasAttribute('role')]).toEqual([false, false, false]);
    } finally {
      globalThis.ResizeObserver = original;
    }
  });
});

it('keeps a bar whose own show= fails, even when all its segments are hidden (#374 review)', () => {
  const md = '```calc\ninput on = 1 in 0..1\n```\n\n:edit{input=on}\n\n:::bars[S]\n::bar[A]{show=on}\n::segment[X]{value=1}\n::bar[B]{show="1/0"}\n::segment[X]{value=2 show=on}\n:::\n';
  const { host, set, rows } = setup(md);
  set('on', '0');
  const b = rows()[1]!;
  expect(b.hidden).toBe(false);
  expect(b.textContent).toContain('⚠ show:');
  expect(host.querySelector<HTMLElement>('.active-bars-list')!.hidden).toBe(false);
  // The live markup matches a fresh server render with on = 0.
  const fresh = document.createElement('div');
  fresh.innerHTML = renderActive(md.replace('input on = 1', 'input on = 0'), { locale: 'en-US' }).html;
  expect(fresh.querySelectorAll<HTMLElement>('.active-bars-list > li')[1]!.hidden).toBe(false);
});
