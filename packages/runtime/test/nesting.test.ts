// @vitest-environment jsdom
import { MAX_MARKDOWN_DEPTH, renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { mount } from '../src/index.js';

it('mounts a page whose Markdown nests to the limit, and past it (#670)', async () => {
  const deepest = `${'- '.repeat(MAX_MARKDOWN_DEPTH - 1)}:value[x + 1] $y = {{x}}$`;
  const { html, messages } = renderActive(`\`\`\`calc\ninput x = 2 in 0..9\n\`\`\`\n\n${deepest}\n\n${'> '.repeat(5000)}a`, { locale: 'en-US' });
  expect(messages).toEqual([{ message: expect.stringContaining('nests more than'), line: 7, column: 2 * MAX_MARKDOWN_DEPTH + 1, severity: 'error' }]);
  const root = document.createElement('div');
  root.innerHTML = html;
  const page = mount(root, { locale: 'en-US' });
  page.session.set('x', 5);
  await page.settled();
  expect(root.querySelector('output')?.textContent).toBe('6');
  expect(root.querySelector('.active-math')?.textContent).toContain('5');
  page.destroy();
});
