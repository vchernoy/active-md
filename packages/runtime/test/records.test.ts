// @vitest-environment jsdom
// Calc records (#298, #316) after mount: a field recomputes when an input it reads changes.
import { renderActive } from '@vchernoy/remark-active';
import katex from 'katex';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

const SOURCE = '```calc\ninput rate = 5 in 0..20\nrec = { live: rate * 2, fixed: 7 }\n```\n\n'
  + ':edit{input=rate}\n\nL :value[rec.live] F :value[rec.fixed]\n\n$$ {{ rec.live }} $$\n\n:::when[rec.live > 12]\nHigh\n:::\n';

it('recomputes values, math and conditions that read a record field', async () => {
  const host = document.createElement('div');
  host.innerHTML = renderActive(SOURCE, { locale: 'en-US' }).html;
  document.body.append(host);
  const m = mount(host, { locale: 'en-US', loadKatex: async () => katex });
  await m.settled();
  const value = (expr: string) => host.querySelector(`[data-active-value="${expr}"]`)!.textContent;
  const block = host.querySelector<HTMLElement>('[data-active-when]')!;
  expect(value('rec.live')).toBe('10');
  expect(block.hidden).toBe(true);
  const input = host.querySelector<HTMLInputElement>('input[data-active-input="rate"]')!;
  input.value = '7';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await m.settled();
  expect(value('rec.live')).toBe('14');
  expect(value('rec.fixed')).toBe('7');
  expect(host.querySelector('math')!.textContent).toContain('14');
  expect(block.hidden).toBe(false);
  m.destroy();
});

const THROUGH = '```calc\ninput rate = 5 in 0..20\nfn step(s) { { balance: s.balance * (1 + s.rate / 100), rate: s.rate } }\ns0 = { balance: 100, rate: rate }\n```\n\n'
  + ':edit{input=rate}\n\nB :value[step(s0).balance]\n\n$$ {{ step(step(s0)).balance }} $$\n\n:::when[step(s0).balance > 106]\nHigh\n:::\n';

it('recomputes values, math and conditions through a function that takes and returns a record (#316)', async () => {
  const host = document.createElement('div');
  const rendered = renderActive(THROUGH, { locale: 'en-US' });
  expect(rendered.messages).toEqual([]);
  host.innerHTML = rendered.html;
  document.body.append(host);
  const m = mount(host, { locale: 'en-US', loadKatex: async () => katex });
  await m.settled();
  const value = () => host.querySelector('[data-active-value]')!.textContent;
  const block = host.querySelector<HTMLElement>('[data-active-when]')!;
  expect(value()).toBe('105');
  expect(host.querySelector('math')!.textContent).toContain('110.25');
  expect(block.hidden).toBe(true);
  const input = host.querySelector<HTMLInputElement>('input[data-active-input="rate"]')!;
  input.value = '10';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await m.settled();
  expect(value()).toBe('110');
  expect(host.querySelector('math')!.textContent).toContain('121');
  expect(block.hidden).toBe(false);
  m.destroy();
});
