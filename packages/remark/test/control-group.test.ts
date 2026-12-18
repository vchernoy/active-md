import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const calc = '```calc\ninput x = 1\n```\n\n';

it.each([
  [':::controls\n::edit[X]{input=x}\n:::', 'nonempty'],
  [':::controls[Cost]{class=foo}\n::edit[X]{input=x}\n:::', 'no attributes'],
  [':::controls[Empty]\n:::', '1 to 256'],
  [':::controls[Cost]\n:value[x]\n:::', 'plain label'],
  ['::::controls[Outer]\n:::controls[Inner]\n::edit[X]{input=x}\n:::\n::::', 'controls rows'],
  ['::::when[x]\n:::controls[Cost]\n::edit[X]{input=x}\n:::\n::::', 'hide its own'],
])('reports invalid groups at the source: %s', (body, part) => {
  expect(renderActive(calc + body).messages).toContainEqual(expect.objectContaining({
    severity: 'error', line: 5, message: expect.stringContaining(part),
  }));
});
