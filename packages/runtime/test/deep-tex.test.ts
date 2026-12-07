// @vitest-environment jsdom
import { expect, it } from 'vitest';
import katex from 'katex';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

// #244: KaTeX's recursive parser overflows the stack on very deep nesting.
const deep = (n: number) => '{ '.repeat(n) + 'x' + ' }'.repeat(n);

it('shows a red error instead of throwing on deeply nested math, on the server and live', async () => {
  const source = '```calc\ninput n = 1\n```\n\n:input[n]\n\n$$ ' + deep(5000) + ' + {{n}} $$';
  const root = document.createElement('div');
  root.innerHTML = renderActive(source).html;
  const error = root.querySelector('.katex-error')!;
  expect(error.getAttribute('title')).toBe('the formula is nested too deeply');
  expect(error.textContent).toContain('{ { x } }');
  const live = mount(root, { loadKatex: async () => katex });
  const input = root.querySelector('input')!;
  input.value = '2'; input.dispatchEvent(new Event('input', { bubbles: true })); await live.settled();
  expect(root.querySelector('.katex-error')!.getAttribute('title')).toBe('the formula is nested too deeply');
  expect(root.querySelector('.katex-error')!.textContent).toContain('+ {2}');
  live.destroy();
});

it('renders up to 100 levels and refuses 101 without asking KaTeX (#243)', () => {
  const html = renderActive('$$ ' + deep(100) + ' $$').html;
  expect(html).not.toContain('katex-error');
  expect(html).toContain('<math');
  expect(renderActive('$$ ' + deep(101) + ' $$').html).toContain('title="the formula is nested too deeply"');
});
