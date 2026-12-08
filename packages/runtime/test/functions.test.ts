// @vitest-environment jsdom
// User functions (fn, #275) after mount: a call recomputes when an input its function reads changes (#284).
import { renderActive } from '@vchernoy/remark-active';
import katex from 'katex';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

const calc = '```calc\ninput rate = 5 in 0..20\ninput other = 1 in 0..10\nfn grow(amount, years) { amount * (1 + rate / 100) ^ years }\nfn double(x) { x * 2 }\n```\n\n';

function setup(md: string) {
  const host = document.createElement('div');
  host.innerHTML = renderActive(md, { locale: 'en-US' }).html;
  document.body.append(host);
  const m = mount(host, { locale: 'en-US', loadKatex: async () => katex });
  const set = (name: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(`input[data-active-input="${name}"]`)!;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const value = (expr: string) => host.querySelector(`[data-active-value="${expr}"]`)!.textContent;
  return { host, m, set, value };
}

const SOURCE = calc + ':edit{input=rate} :edit{input=other}\n\n'
  + 'G :value[grow(1000, 1)]{format=fixed:2} D :value[double(other)]\n\n'
  + '$$ {{ grow(100, 2) | fixed:2 }} $$\n\n'
  + ':::when[grow(100, 1) > 108]\nHigh growth\n:::\n\n'
  + ':::bars[B]{format=fixed:0}\n::bar[G]{value="grow(100, 1)"}\n:::\n';

it('recomputes values, math, conditions and charts that call a function reading the input', async () => {
  const { host, m, set, value } = setup(SOURCE);
  await m.settled();
  const block = host.querySelector<HTMLElement>('[data-active-when]')!;
  const bar = () => host.querySelector('.active-chart-share')!.textContent;
  expect(value('grow(1000, 1)')).toBe('1,050.00');
  expect(value('double(other)')).toBe('2');
  expect(host.querySelector('math')!.textContent).toContain('110.25');
  expect(block.hidden).toBe(true);
  expect(bar()).toBe('105');

  set('rate', '10');
  await m.settled();
  expect(value('grow(1000, 1)')).toBe('1,100.00');
  // Math updates the same way the renderer would draw it at the new rate.
  const server = document.createElement('div');
  server.innerHTML = renderActive(SOURCE.replace('input rate = 5', 'input rate = 10'), { locale: 'en-US' }).html;
  expect(host.querySelector('math')!.outerHTML).toBe(server.querySelector('math')!.outerHTML);
  expect(host.querySelector('math')!.textContent).toContain('121.00');
  expect(block.hidden).toBe(false);
  expect(bar()).toBe('110');
  expect(value('double(other)')).toBe('2');

  set('other', '4');
  expect(value('double(other)')).toBe('8');
  expect(value('grow(1000, 1)')).toBe('1,100.00');
  m.destroy();
});

it('leaves a binding alone when the changed input is not read by its function', () => {
  const { host, m, set } = setup(calc + ':edit{input=rate} :edit{input=other}\n\nD :value[double(other)]');
  const out = host.querySelector('[data-active-value="double(other)"]')!;
  const changes: MutationRecord[] = [];
  const observer = new MutationObserver(records => changes.push(...records));
  observer.observe(out, { childList: true, characterData: true, subtree: true });
  set('rate', '12');
  observer.takeRecords().forEach(r => changes.push(r));
  observer.disconnect();
  expect(changes).toEqual([]);
  expect(m.session.get('rate')).toEqual({ kind: 'value', value: 12 });
  m.destroy();
});

it('names the same document line as the renderer when an error inside a function shows after an update (#286)', () => {
  const md = '```calc\ninput d = 1 in 0..5\nfn inv(x) { 1 / (x - d) }\n```\n\n:edit{input=d}\n\n```calc\nlate = inv(0)\n```\n\n:value[late] :value[inv(0)]';
  const { m, set, value } = setup(md);
  expect(value('late')).not.toContain('division by zero');
  set('d', '0');
  expect(value('late')).toContain('division by zero (in inv, called on line 9)');
  expect(value('inv(0)')).toContain('division by zero (in inv)');
  expect(value('inv(0)')).not.toContain('called on line');
  // Exactly what the renderer shows for the same values.
  const server = document.createElement('div');
  server.innerHTML = renderActive(md.replace('input d = 1', 'input d = 0'), { locale: 'en-US' }).html;
  expect(value('late')).toBe(server.querySelector('[data-active-value="late"]')!.textContent);
  m.destroy();
});
