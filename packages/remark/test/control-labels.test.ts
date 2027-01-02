import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

const calc = '```calc\nbase = 100\nvalue = 7\ninput plan = base in 100..200\ninput test = 0\ndependent = test * 0\n```\n\n';

it('renders static numeric labels with a scoped option value and normal group and inline scope', () => {
  const source = calc + [
    ':edit[Base {{base}} and {{value}}]{input=test}',
    '::slider[Rate {{sqrt(base) | fixed:2}}]{input=plan}',
    ':::select[Plan {{value}}]{input=plan}\n::option[Monthly {{value | fixed:2}}]{value=base}\n::option[Monthly {{value | fixed:2}}]{value="base * 2"}\n:::',
    ':::radio[Plan {{base | fixed}}]{input=plan}\n::option[Annual {{value*12*1}}]{value=base}\n::option[Annual {{value * 12 + base}}]{value=200}\n:::',
  ].join('\n\n');
  const result = renderActive(source, { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelector('input[type=number]')?.getAttribute('aria-label')).toBe('Base 100 and 7');
  expect(doc.querySelector('.active-input-label')?.textContent).toBe('Rate 10.00');
  expect(doc.querySelector('select')?.getAttribute('aria-label')).toBe('Plan 7');
  expect([...doc.querySelectorAll('option')].map(node => node.textContent)).toEqual(['Monthly 100.00', 'Monthly 200.00']);
  expect(doc.querySelector('legend')?.textContent).toBe('Plan 100');
  expect([...doc.querySelectorAll('fieldset label')].map(node => node.textContent)).toEqual(['Annual 1,200', 'Annual 2,500']);
});

it.each([
  ['{{test}}', 'depends on a Calc input'],
  ['{{dependent}}', 'depends on a Calc input'],
  ['{{if(0, test, 5)}}', 'depends on a Calc input'],
  ['{{unknown}}', 'unknown name'],
  ['{{1/0}}', 'zero'],
  ['{{base | money}}', 'use auto, int, fixed:N, plain or plain:N'],
  ['{{base | fixed:16}}', 'N from 0 to 15'],
  ['{{base | }}', 'expected expression | format'],
  ['{{base | fixed | auto}}', 'use one | format separator'],
  ['{{test | fixed:2}}', 'Use :value beside the control'],
  ['{{', 'unclosed interpolation'],
  ['{{}}', 'malformed interpolation'],
  ['{{ x }', 'unclosed interpolation'],
])('preserves invalid interpolation %s and reports it at the label', (literal, diagnostic) => {
  const result = renderActive(calc + `::edit[Label ${literal}]{input=test}`);
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0]).toMatchObject({ line: 9, column: 1 });
  expect(result.messages[0]?.message).toContain(diagnostic);
  expect(new JSDOM(result.html).window.document.querySelector('.active-input-label')?.textContent).toBe(`Label ${literal}`);
});

it('keeps escaped braces literal and renders markup-looking source only as text', () => {
  const label = String.raw`<img src=x onerror=alert(1)> \{{test}} **plain** {{base}}`;
  const result = renderActive(calc + `::edit[${label}]{input=test}`);
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelector('.active-input-label')?.textContent).toBe('<img src=x onerror=alert(1)> {{test}} **plain** 100');
  expect(doc.querySelector('img, strong')).toBeNull();
});

it('limits interpolation work per document', () => {
  const result = renderActive(calc + Array.from({ length: 257 }, () => '::edit[{{base}}]{input=test}').join('\n\n'));
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0]?.message).toContain('256 label expressions');
});

it.each([false, true])('shares the expression budget with live chart labels (chart first: %s)', chartFirst => {
  const controls = Array.from({ length: 256 }, () => '::edit[{{base}}]{input=test}').join('\n\n');
  const chart = ':::bars[Chart {{plan}}]\n::bar[A]{value=1}\n:::';
  const source = calc + (chartFirst ? chart + '\n\n' + controls : controls + '\n\n' + chart);
  const failedOffset = chartFirst ? source.lastIndexOf('::edit') : source.indexOf(':::bars');
  const result = renderActive(source);
  expect(result.messages).toEqual([expect.objectContaining({
    severity: 'error', line: source.slice(0, failedOffset).split('\n').length,
    message: expect.stringContaining('document exceeds 256 label expressions'),
  })]);
  expect(result.messages[0]!.message.startsWith(chartFirst ? 'control label:' : 'chart label:')).toBe(true);
});

it('names the label of a chart as one, also when it has no live value (#912)', () => {
  const problem = (chart: string) => renderActive(calc + chart).messages.map(message => message.message);
  const message = 'chart label: unknown name "nope"';
  expect(problem(':::bars[T {{nope}}]\n::bar[A]{value=1}\n:::')).toEqual([message]);
  expect(problem(':::pie[T]\n::slice[A {{nope}}]{value=1}\n:::')).toEqual([message]);
  expect(problem(':::bars[T]\n::bar[A]\n::segment[S {{nope}}]{value=1}\n:::')).toEqual([message]);
  const generated = (label: string) => problem(`:::bars[T]{rows=range(1,3) limit=3}\n::bar[{{row}}]\n::segment[${label}]{value=row}\n:::`);
  expect(generated('A {{nope}}')).toEqual([message]);
  expect(generated('A {{test}}')).toEqual(['chart label: interpolation depends on a Calc input. This label uses constants. Use :value beside the chart to show a live result']);
  expect(problem('::edit[A {{test}}]{input=test}')).toEqual(['control label: interpolation depends on a Calc input. Control labels use constants. Use :value beside the control to show a live result']);
});

it('reports option-expression errors at the option and preserves option-value validation', () => {
  const invalidLabel = renderActive(calc + ':::radio[Plan]{input=plan}\n::option[{{test}}]{value=base}\n:::');
  expect(invalidLabel.messages[0]).toMatchObject({ line: 10, column: 1, message: expect.stringContaining('depends on a Calc input') });
  const invalidValue = renderActive(calc + ':::radio[Plan]{input=plan}\n::option[{{value}}]{value=value}\n:::');
  expect(invalidValue.messages[0]?.message).toContain('outside the calc input range');
  expect(invalidValue.html).not.toContain('<fieldset');
});

it.each([
  // D1 (#217): in a run of braces the placeholder opens at the last two; the rest is literal text.
  ['{{{{base}}}}', 'Label {{100}}'],
  ['{{{ base }}}', 'Label {100}'],
  ['\\{{base}}', 'Label {{base}}'],
  ['{{ { m = base * 12; m } | fixed:2 }}', 'Label 1,200.00'],
  ['{{ { b = base; { c = b + 1; c } } }}', 'Label 101'],
  ['{{ {x = 2; x} }} and {{base}}', 'Label 2 and 100'],
])('renders placeholder %s in a control label as %s', (literal, text) => {
  const result = renderActive(calc + `::edit[Label ${literal}]{input=test}`, { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  expect(new JSDOM(result.html).window.document.querySelector('.active-input-label')?.textContent).toBe(text);
});

it.each([
  ['{{ { t = test; t } }}', 'depends on a Calc input'],
  ['{{ { t = 2 } }}', 'a block must end with an expression'],
  ['{{ { t = 2; u } }}', 'unknown name "u"'],
])('rejects block placeholder %s in a control label', (literal, diagnostic) => {
  const result = renderActive(calc + `::edit[Label ${literal}]{input=test}`);
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0]).toMatchObject({ line: 9, column: 1 });
  expect(result.messages[0]?.message).toContain(diagnostic);
});

it('keeps an option label\'s scoped value inside a block, and lets a local named value shadow it', () => {
  const source = calc + ':::select[Plan]{input=plan}\n::option[A {{ { y = value * 2; y } }}]{value=base}\n::option[B {{ { value = 3; value } }}]{value=200}\n:::';
  const result = renderActive(source, { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  expect([...new JSDOM(result.html).window.document.querySelectorAll('option')].map(node => node.textContent)).toEqual(['A 200', 'B 3']);
});

it.each([
  // Bars and pies show live values in their labels (#240); a control nested in them still can't run.
  [':::bars[Title :slider[n]]\n::bar[A]{value=n}\n:::', 1, 15, ':slider'],
  [':::pie[Pie]\n::slice[Slice :value[n] :edit[n]]{value=n}\n:::', 2, 25, ':edit'],
  [':::numberline[Line]{min=0 max=5}\n::point[Point :value[n]]{value=n}\n:::', 2, 15, ':value'],
  [':::numberline[Line]{min=0 max=5}\n::range[Range :value[n]]{from=0 to=n}\n:::', 2, 15, ':value'],
])('warns at a nested value directive in %s', (source, line, column, name) => {
  const { messages } = renderActive('~~~calc\nn = 2\n~~~\n\n' + source);
  expect(messages.map(message => ({
    line: message.line,
    column: message.column,
    message: message.message,
  }))).toEqual([{
    line: line + 4,
    column,
    message: expect.stringContaining(`${name} does not run inside a label`),
  }]);
});


it.each([
  '::edit[:literal[:value[n]]]{input=x}',
  '::edit[**:literal[:slider[n]]**]{input=x}',
  ':::radio[Choose]{input=x}\n::option[:literal[:value[n]]]{value=2}\n::option[Three]{value=3}\n:::',
])('preserves unknown literal wrappers in labels without a binding warning: %s', source => {
  const result = renderActive('~~~calc\ninput x = 2 in 0..5\nn = 2\n~~~\n\n' + source);
  expect(result.messages).toEqual([]);
  expect(result.html).toContain(source.includes(':slider') ? ':literal[:slider[n]]' : ':literal[:value[n]]');
});

it('still warns about a real binding after a literal wrapper', () => {
  const result = renderActive('~~~calc\ninput x = 2 in 0..5\nn = 2\n~~~\n\n::edit[:literal[:value[n]] :value[n]]{input=x}');
  expect(result.messages).toEqual([{
    message: expect.stringContaining(':value does not run inside a label'),
    line: 6, column: 28, severity: 'warning',
  }]);
});
