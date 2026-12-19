import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

it('reports a quoted closing bracket that leaves a conditional as prose', () => {
  const block = ':::when[r == "a]b"]\nvisible\n:::';
  const calc = '```calc\nr = "a]b"\nok = r == "a]b"\n```\n\n';
  expect(renderActive(calc + block).messages).toMatchObject([{ line: 6, column: 1, severity: 'error', message: expect.stringContaining('Malformed when') }]);
  expect(renderActive(calc + block.replace('r == "a]b"', 'ok')).messages).toEqual([]);
  expect(renderActive('```markdown\n' + block + '\n```').messages).toEqual([]);
});

it('reports the first excess string once and still bounds every output', () => {
  const source = '```calc\ns = "' + 'a'.repeat(4096) + '"\n```\n\n' + ':value[s]\n\n'.repeat(70);
  const { messages, html } = renderActive(source);
  expect(messages).toMatchObject([{ line: 133, message: 'document exceeds 256 KiB of Calc text' }]);
  expect(html.match(/class="active-value active-error/g)).toHaveLength(6);
});
