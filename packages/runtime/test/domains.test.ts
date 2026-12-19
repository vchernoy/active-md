// @vitest-environment jsdom
import { expect, it } from 'vitest';
import katex from 'katex';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

/** A finite calc domain (#566) holds without any control, for restores and host writes alike. */

const source = '```calc\ninput h = 10 in [10, 15, 20]\ninput extras = [5] in [5, 10, 20]\nyears = 2026 - h\ntotal = sum(extras)\n```\n\n:value[years] :value[total]';
function fixture(text = source) {
  const root = document.createElement('div'); root.innerHTML = renderActive(text).html;
  return root;
}

it('restores members and skips non-members, keeping the default', async () => {
  const root = fixture();
  const live = mount(root, { initialInputs: new Map<string, number | number[]>([['h', 15], ['extras', [10, 20]]]), loadKatex: async () => katex });
  await live.settled();
  expect(live.session.inputValues().get('h')).toBe(15);
  expect(root.querySelector('output[data-active-value="years"]')?.textContent).toBe('2,011');
  expect(root.querySelector('output[data-active-value="total"]')?.textContent).toBe('30');
  live.destroy();

  const skipped = fixture();
  const other = mount(skipped, { initialInputs: new Map<string, number | number[]>([['h', 12], ['extras', [5, 7]]]), loadKatex: async () => katex });
  await other.settled();
  expect(other.session.inputValues().get('h')).toBe(10);
  expect(other.session.get('extras')).toEqual({ kind: 'array', items: [5] });
  expect(skipped.querySelector('output[data-active-value="years"]')?.textContent).toBe('2,016');
  other.destroy();
});

it('rejects host writes outside the domain and keeps the current value', async () => {
  const root = fixture();
  const live = mount(root, { loadKatex: async () => katex });
  await live.settled();
  expect(live.session.set('h', 20)).toBeUndefined();
  expect(live.session.set('h', 17)).toBe('choose one of [10, 15, 20]');
  await live.settled();
  expect(live.session.inputValues().get('h')).toBe(20);
  expect(root.querySelector('output[data-active-value="years"]')?.textContent).toBe('2,006');
  live.destroy();
});

it('mounts a page whose assertions were checked at render, without running them', async () => {
  const root = fixture('```calc\nxs = [1, 2, 3]\nassert len(xs) == 3\nn = len(xs)\n```\n\n:value[n]');
  const live = mount(root, { loadKatex: async () => katex });
  await live.settled();
  expect(root.querySelector<HTMLElement>('.active-doc')?.dataset.activeCalc).not.toContain('assert');
  expect(live.session.program.diagnostics).toEqual([]);
  expect(live.session.program.assertions).toBeUndefined();
  expect(root.querySelector('output[data-active-value="n"]')?.textContent).toBe('3');
  live.destroy();
});
