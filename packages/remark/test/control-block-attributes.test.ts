import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

const model = '```calc\ninput x = 2\nlimit = 10\n```\n\n';

it('resolves quoted constant blocks in slider max and step through Markdown', () => {
  const result = renderActive(model + ':slider[Amount]{input=x min=0 max="{ ceiling = limit; ceiling }" step="{ unit = 1; unit / 2 }"}');
  expect(result.messages).toEqual([]);
  const slider = new JSDOM(result.html).window.document.querySelector<HTMLInputElement>('input[type=range]');
  expect(slider).not.toBeNull();
  expect([slider!.min, slider!.max, slider!.step, slider!.value]).toEqual(['0', '10', '0.5', '2']);
});

it.each([
  ['max', 'min=0 max="{ ceiling = x; ceiling * 2 }" step=1'],
  ['step', 'min=0 max=10 step="{ unit = x; unit / 2 }"'],
])('rejects a quoted input-dependent %s block at its directive', (field, attributes) => {
  const result = renderActive(model + `:slider[Amount]{input=x ${attributes}}`);
  expect(result.messages).toEqual([{
    message: `${field} needs a finite numeric constant proven within calc limits`,
    severity: 'error', line: 6, column: 1,
  }]);
  expect(new JSDOM(result.html).window.document.querySelector('input[type=range]')).toBeNull();
});

it('accepts a constant block with an input confined to a discarded lazy branch', () => {
  const result = renderActive(model + ':slider[Amount]{input=x min=0 max="{ ceiling = if(1, limit, x); ceiling }" step=1}');
  expect(result.messages).toEqual([]);
  expect(new JSDOM(result.html).window.document.querySelector<HTMLInputElement>('input[type=range]')?.max).toBe('10');
});
