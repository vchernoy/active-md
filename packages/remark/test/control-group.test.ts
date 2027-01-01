import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

const calc = '```calc\ninput x = 1\n```\n\n';

it.each([
  [':::controls\n::edit[X]{input=x}\n:::', 'nonempty'],
  [':::controls[Cost]{class=foo}\n::edit[X]{input=x}\n:::', 'no attributes'],
  [':::controls[Empty]\n:::', '1 to 256'],
  [':::controls[Cost]\n:value[x]\n:::', 'plain label'],
  ['::::controls[Outer]\n:::controls[Inner]\n::edit[X]{input=x}\n:::\n::::', 'controls rows'],
  ['::::controls[Outer]\n:::note\nUnsupported nested content\n:::\n::::', 'controls rows'],
  ['::::when[x]\n:::controls[Cost]\n::edit[X]{input=x}\n:::\n::::', 'hide its own'],
])('reports invalid groups at the source: %s', (body, part) => {
  expect(renderActive(calc + body).messages).toContainEqual(expect.objectContaining({
    severity: 'error', line: 5, message: expect.stringContaining(part),
  }));
});

it('keeps prose, links and charts inside the fieldset without relabelling prose', () => {
  const source = calc + '::::controls[Cost]\n::edit[X]{input=x}\n\n'
    + 'Total: :value[x]\n\n'
    + '**Assumption:** at most :value[x] units. [Read more](/details).\n\n'
    + ':::pie[Composition]\n::slice[Cost]{value=x}\n::slice[Other]{value=2}\n:::\n\n'
    + ':::bars[Comparison]\n::bar[Cost]{value=x}\n::bar[Other]{value=2}\n:::\n\n'
    + '[Unsafe](javascript:alert%281%29)\n::::';
  const result = renderActive(source, { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  const { document } = new JSDOM(result.html).window;
  const group = document.querySelector('fieldset.active-controls')!;
  expect(group.querySelector('legend')?.textContent).toBe('Cost');
  expect(group.querySelector('.active-control-group .active-result > output')?.textContent).toBe('1');
  expect(group.querySelector('p strong')?.textContent).toBe('Assumption:');
  expect(group.querySelector('p a[href="/details"]')?.textContent).toBe('Read more');
  expect(group.querySelector('p output')?.textContent).toBe('1');
  expect(group.querySelector('figure.active-pie')).not.toBeNull();
  expect(group.querySelector('.active-bars')).not.toBeNull();
  expect(group.querySelector('a[href^="javascript:"]')).toBeNull();
});

it('groups controls that stand next to each other only after a hidden block is gone', () => {
  const slider = '::slider[A]{input=x min=0 max=9 step=1}';
  const groupSizes = (body: string) => {
    const result = renderActive(calc + body);
    expect(result.messages).toEqual([]);
    return [...new JSDOM(result.html).window.document.querySelectorAll('.active-control-group')].map(group => group.querySelectorAll('input').length);
  };
  expect(groupSizes(`${slider}\n\n:::when[0]\nhidden\n:::\n\n${slider}`)).toEqual([2]);
  expect(groupSizes(`${slider}\n\n:::when[1]\nshown\n:::\n\n${slider}`)).toEqual([]);
});

it('keeps chart validation at the original child position', () => {
  const result = renderActive(calc + '::::controls[Cost]\n::edit[X]{input=x}\n\n:::pie[P]\n::slice[A]{value=missingName}\n:::\n::::');
  expect(result.messages).toContainEqual(expect.objectContaining({
    severity: 'error', line: 8, message: expect.stringContaining('missingName'),
  }));
});

it('shares the label-expression budget across groups and their walked child controls', () => {
  const title = '{{7}}'.repeat(128);
  const result = renderActive(calc + `:::controls[${title}]\n::edit[X]{input=x min=0 max=1 step=1}\n:::\n\n:::checkboxes[${title}]\n::checkbox[{{7}}]{input=x}\n:::`);
  expect(result.messages).toEqual([expect.objectContaining({
    line: 10, column: 1, severity: 'error', message: 'control label: document exceeds 256 label expressions',
  })]);
  const document = new JSDOM(result.html).window.document;
  expect([...document.querySelectorAll('fieldset > legend')].map(el => el.textContent)).toEqual(['7'.repeat(128), '7'.repeat(128)]);
});
