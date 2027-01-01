import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

// #86: :::checkbox groups bound to array inputs.
const calc = '```calc\ninsurance = 10\ninput extras = [20, insurance] in 0..100\ninput qty = 1\ntotal = 50 + sum(extras)\n```\n\n';
const group = ':::checkbox[Extras]{input=extras}\n::option[Insurance (+{{value}})]{value=insurance}\n::option[**Gift** wrap & <img src=x onerror=bad>]{value=5}\n::option[Tracking]{value=20}\n:::\n';
const boxes = (html: string) => [...new JSDOM(html).window.document.querySelectorAll<HTMLInputElement>('fieldset input')].map(box => [box.type, box.value, box.checked]);

it.each([':checkbox[Extras]{input=extras}', '::checkbox[Extras]{input=extras}'])('warns at an unsupported checkbox form without changing its literal text (%s)', markdown => {
  const result = renderActive(calc + markdown);
  expect(result.messages).toEqual([expect.objectContaining({
    severity: 'warning', line: 8, column: 1,
    message: 'checkbox controls need the :::checkbox container form with ::option children',
  })]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelector('fieldset')).toBeNull();
  expect(doc.body.textContent).toContain(markdown);
});

it.each([
  [':checkbox[Array]{input=extras}', 'checkbox controls need the :::checkbox container form with ::option children'],
  ['::checkbox[Ungrouped]{input=flag}', 'use :checkbox[label]{input=name} inline or place ::checkbox inside :::checkboxes'],
])('continues rendering siblings after restoring unsupported checkbox source (%s)', (unsupported, message) => {
  const source = '```calc\ninput flag = 0 in 0..1\ninput extras = []\n```\n\n' + unsupported + '\n\n:checkbox[Valid]{input=flag} :value[flag]';
  const result = renderActive(source);
  expect(result.messages).toEqual([expect.objectContaining({ message, severity: 'warning', line: 6, column: 1 })]);
  const doc = new JSDOM(result.html).window.document;
  expect(doc.body.textContent).toContain(unsupported);
  const checkbox = doc.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
  expect(checkbox).toHaveLength(1);
  expect(checkbox[0]!.dataset.activeInput).toBe('flag');
  expect(checkbox[0]!.closest('label')?.textContent).toBe('Valid');
  expect(doc.querySelector('output')?.textContent).toBe('0');
});

it('renders a native fieldset with a legend, safe visible labels and the calc default checked', () => {
  const result = renderActive(calc + group + '\nTotal :value[total]\n');
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  const fieldset = doc.querySelector('fieldset')!;
  expect(fieldset.className).toBe('active-input-checkbox');
  expect(fieldset.dataset.activeInput).toBe('extras');
  expect(fieldset.querySelector('legend')?.textContent).toBe('Extras');
  expect(boxes(result.html)).toEqual([['checkbox', '10', true], ['checkbox', '5', false], ['checkbox', '20', true]]);
  // Each checkbox is inside its label, so the label names it and clicking the text toggles it.
  expect([...fieldset.querySelectorAll('label')].map(label => [label.textContent, label.querySelector('input') !== null]))
    .toEqual([['Insurance (+10)', true], ['Gift wrap & <img src=x onerror=bad>', true], ['Tracking', true]]);
  expect(fieldset.querySelector('img,[onerror],[name]')).toBeNull();
  expect(doc.querySelector('output')?.textContent).toBe('80');
});

it('renders an empty default with nothing checked, and several synchronized groups in their own order', () => {
  const source = calc.replace('[20, insurance]', '[]') + group + '\n' + group.replace(/::option\[Tracking\]\{value=20\}\n/, '').replace('::option[Insurance', '::option[Tracking]{value=20}\n::option[Insurance');
  const result = renderActive(source);
  expect(result.messages).toEqual([]);
  expect(boxes(result.html).map(([, value, checked]) => [value, checked])).toEqual([['10', false], ['5', false], ['20', false], ['20', false], ['10', false], ['5', false]]);
});

it.each([
  [group.replace('{value=5}', '{value=20}'), 'checkbox option values must be unique'],
  [group.replace('{value=5}', '{value=0}').replace('{value=insurance}', '{value=-0}'), 'checkbox option values must be unique'],
  [group.replace('::option[Tracking]{value=20}\n', ''), 'checkbox options must include every member of the calc default; 20 is missing'],
  [group.replace('{value=5}', '{value=101}'), 'checkbox option is outside the calc input range'],
  [group.replace('{value=5}', '{value=qty}'), 'option value'],
  [group.replace('{value=5}', '{value=Infinity}'), 'option value'],
  [group.replace('{input=extras}', '{input=extras default=10}'), 'checkbox accepts only input=, options=, apply=, require= and message=; defaults belong in calc'],
  [group.replace('{input=extras}', '{input=qty}'), '"qty" is a number input; a checkbox group needs an array input, such as input qty = []'],
  [group.replace('{input=extras}', '{input=nope}'), 'checkbox input= must name a calc array input, such as input extras = []'],
  [group.replace('[Extras]', ''), 'checkbox needs a nonempty bracket label'],
  [':::checkbox[Extras]{input=extras}\n:::\n', 'checkbox needs 1 to 256 options'],
  [group.replace('::option[Tracking]{value=20}', '::bar[Tracking]{value=1}'), 'checkbox children must be ::option[label]{value=number}'],
  [group.replace('{value=5}', '{value=5 color=red}'), 'each option needs a nonempty label and finite numeric value only'],
  [group + '\n' + group.replace('{value=5}', '{value=6}'), 'checkbox groups sharing an input must have the same option values'],
  [group.replace('[Extras]', '[Extras {{qty}}]'), 'interpolation depends on a Calc input'],
])('reports an invalid group at its position (%#)', (markdown, message) => {
  const result = renderActive(calc + markdown);
  expect(result.messages).toEqual([expect.objectContaining({ line: expect.any(Number), column: expect.any(Number), message: expect.stringContaining(message) })]);
  expect(result.messages[0]!.line).toBeGreaterThanOrEqual(8);
  // The invalid group renders as its error; a valid first group (in the sharing case) keeps its checkboxes, and
  // a label error, as for radio groups, is reported while the group still renders.
  const label = message.startsWith('interpolation');
  expect((result.html.match(/type="checkbox"/g) ?? []).length).toBe(markdown.startsWith(group + '\n') || label ? 3 : 0);
});

it.each([':::checkbox[Bad]{input=bad}', ':::select[Bad]{input=bad size=2 multiple}'])(
  'rejects duplicate selection defaults only at the repeated element with %s', control => {
    const result = renderActive('```calc\ninput bad = [0, -0]\n```\n\n' + control + '\n::option[Zero]{value=0}\n:::\n');
    expect(result.messages).toEqual([expect.objectContaining({ message: '0 is chosen more than once', line: 2, column: 17 })]);
    expect(result.html).toContain('⚠ "bad" has an error');
    expect(result.html).not.toContain('data-active-input="bad"');
  },
);

it('looks up prices for option identities, as CONTROLS suggests', () => {
  const source = '```calc\ninput extras = [1, 2]\ncost = sum(for x in extras do if x == 1 then 6 else if x == 2 then 3 else 0)\n```\n\n:::checkbox[Extras]{input=extras}\n::option[Insurance]{value=1}\n::option[Tracking]{value=2}\n::option[Same price as tracking]{value=3}\n:::\n\n:value[cost]\n';
  const result = renderActive(source);
  expect(result.messages).toEqual([]);
  expect(result.html).toMatch(/<output[^>]*>9<\/output>/);
});

it('accepts 256 options and refuses more', () => {
  const options = (n: number) => Array.from({ length: n }, (_, i) => `::option[O${i}]{value=${i}}`).join('\n');
  const source = (n: number) => '```calc\ninput picks = []\n```\n\n:::checkbox[Picks]{input=picks}\n' + options(n) + '\n:::\n';
  expect(renderActive(source(256)).messages).toEqual([]);
  expect(renderActive(source(257)).messages.map(m => m.message)).toEqual(['checkbox needs 1 to 256 options']);
});

it('reports a when block that can hide the only checkbox group of the input it depends on', () => {
  const result = renderActive(calc + '::::when[len(extras) > 0]\n' + group + '::::\n');
  expect(result.messages.map(m => m.message)).toEqual([expect.stringContaining('extras can hide its own only control')]);
});

it.each(['checkbox[Pick]{input=q}', 'select[Pick]{input=q multiple size=2}'])(
  'rejects options outside an explicit element range for %s', control => {
    const source = '```calc\ninput q = [] in array[..2] of 0..2\n```\n\n:::' + control + '\n::option[A]{value=5}\n:::';
    const { messages, html } = renderActive(source);
    expect(messages).toContainEqual(expect.objectContaining({
      message: expect.stringContaining('option is outside the calc input range'), line: 6,
    }));
    expect(html).not.toContain('data-active-input="q"');
    expect(renderActive(source.replace('value=5', 'value=2')).messages).toEqual([]);
  },
);
