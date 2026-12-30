// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

/**
 * A chain of arrays, each made from the one before and all reading an input, is evaluated again on
 * every change. Past the nesting limit it is an error value; it used to overflow the JS stack
 * first, and the update threw.
 */
const tooDeep = '⚠ the calculation is nested too deeply (limit 1000)';
const chain = (n: number, next: (previous: string) => string) => [
  '```calc',
  'input k = 1 in 0..10',
  'a0 = [1, 2, 3]',
  ...Array.from({ length: n }, (_, i) => `a${i + 1} = ${next(`a${i}`)}`),
  `last = a${n}[0]`,
  'near = a40[0]',
  '```',
  '',
  '::slider[K]{input=k step=1}',
  '',
  `Last: :value[last], near: :value[near], computed: :value[a${n}[1] + k]`,
  '',
  `:::table[All]{rows=a${n} limit=5}`,
  '::col[V]{value=row}',
  ':::',
  '',
  ':::table[Near]{rows=a40 limit=5}',
  '::col[V]{value=row}',
  ':::',
  '',
].join('\n');

it.each([
  ['scan', (p: string) => `scan s = 0 for x in ${p} do s + x + k`, ['41', '902', '13,243'], ['81', '1,762', '25,583']],
  ['for', (p: string) => `for x in ${p} do x + k`, ['41', '42', '43'], ['81', '82', '83']],
] as const)('shows a chain of 700 %s arrays as too deep, before and after the input changes', (_, next, before, after) => {
  const result = renderActive(chain(700, next), { locale: 'en-US' });
  expect(result.messages.map(m => m.message)).toEqual([
    'the calculation is nested too deeply (limit 1000)',
    'the calculation is nested too deeply (limit 1000)',
    'table "All": rows (row 1): the calculation is nested too deeply (limit 1000)',
  ]);
  const root = document.createElement('div');
  root.innerHTML = result.html;
  document.body.replaceChildren(root);
  const text = (selector: string) => [...root.querySelectorAll(selector)].map(e => e.textContent);
  const value = (expression: string) => [...root.querySelectorAll('output')].filter(e => e.getAttribute('data-active-value') === expression).map(e => e.textContent);
  const check = (near: readonly string[]) => {
    expect(value('last')).toEqual([tooDeep]);
    expect(value('near')).toEqual([near[0]]);
    expect(value('a700[1] + k')).toEqual([tooDeep]);
    expect(text('[data-active-row-rows="a700"] tbody tr')).toEqual([]);
    expect(text('[data-active-row-rows="a700"] .active-chart-status')).toEqual(['⚠ rows, row 1: the calculation is nested too deeply (limit 1000)']);
    expect(text('[data-active-row-rows="a40"] tbody tr')).toEqual(near);
  };
  check(before);
  const live = mount(root);
  check(before);
  const slider = root.querySelector<HTMLInputElement>('input[type=range]')!;
  slider.value = '2';
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  expect(live.session.get('k')).toEqual({ kind: 'value', value: 2 });
  check(after);
  expect(live.session.set('k', 1)).toBeUndefined();
  check(before);
  live.session.reset();
  check(before);
  live.destroy();
});
