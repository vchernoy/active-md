import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';
const calc = '```calc\ninput delivery = 10 in -10..30\ntotal = 100 + delivery\n```\n\n';
const choices = ':::select[Delivery]{input=delivery}\n::option[Standard]{value=10}\n::option[Express]{value=25}\n::option[Pickup]{value=0}\n:::\n';
it('renders a labeled single native select with the calc default, safe labels and numeric values', () => {
  const result = renderActive(calc + choices + '\n:value[total]');
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  const select = doc.querySelector('select')!;
  expect(select.multiple).toBe(false); expect(select.value).toBe('10');
  expect(select.getAttribute('aria-label')).toBe('Delivery');
  expect(select.closest('label')?.textContent).toContain('Delivery');
  expect([...select.options].map(o => [o.text, o.value, o.selected])).toEqual([['Standard', '10', true], ['Express', '25', false], ['Pickup', '0', false]]);
  expect(doc.querySelector('output')?.textContent).toBe('110');
});
it.each<[source: string, message: string, line?: number]>([
  [choices.replace('value=25', 'value=10'), 'unique', 8],
  [choices.replace('value=10', 'value=11'), 'default'],
  [choices.replace('value=25', 'value=Infinity'), 'finite', 8],
  [choices.replace('value=25', 'value=31'), 'range', 8],
  [choices.replace('value=25', 'value=""'), 'finite', 8],
  [choices.replace('[Express]', '[]'), 'nonempty', 8],
  [choices.replace('input=delivery', 'input=total'), 'declared'],
  [choices.replace('input=delivery', 'input=missing'), 'declared'],
  [choices.replace('[Delivery]', '[]'), 'label'],
  [choices.replace('input=delivery', 'input=delivery value=25'), 'only'],
  [choices.replace('value=25', 'value=25 onclick=bad'), 'only', 8],
  [':::select[Delivery]{input=delivery}\n:::\n', '1 to 256'],
  [choices.replace('::option[Express]{value=25}', 'Unexpected prose'), 'children', 8],
])('rejects invalid select declarations with positions: %s', (source, message, line = 6) => {
  const result = renderActive(calc + source);
  expect(result.messages).toHaveLength(1); expect(result.messages[0]).toMatchObject({ line, column: 1 });
  expect(result.messages[0]!.message).toContain(message); expect(result.html).not.toContain('<select');
});
it('accepts reordered equivalent domains and rejects conflicting domains', () => {
  expect(renderActive(calc + choices + '\n' + choices.replace('::option[Standard]{value=10}\n::option[Express]{value=25}', '::option[Express]{value=25.0}\n::option[Standard]{value=10}')).messages).toEqual([]);
  expect(renderActive(calc + choices + '\n' + choices.replace('value=25', 'value=24')).messages[0]?.message).toContain('same option');
});
it('supports decimal, negative and zero values and rejects negative-zero duplicates', () => {
  expect(renderActive(calc + choices.replace('value=25', 'value=-0.5')).messages).toEqual([]);
  expect(renderActive(calc + choices.replace('value=25', 'value=-0')).messages[0]?.message).toContain('unique');
});
it('bounds option count before building controls', () => {
  const source = '```calc\ninput x = 0\n```\n\n:::select[X]{input=x}\n' + Array.from({ length: 257 }, (_, n) => `::option[${n}]{value=${n}}`).join('\n') + '\n:::';
  expect(renderActive(source).messages[0]?.message).toContain('256');
});
it('uses safe text labels and escapes label attributes', () => {
  const result = renderActive(calc + choices.replace('[Delivery]', '[<img src=x onerror=bad>]').replace('[Express]', '[**Express** & <script>bad</script>]'));
  expect(result.messages).toEqual([]); const doc = new JSDOM(result.html).window.document;
  expect(doc.querySelectorAll('img,script,[onerror]')).toHaveLength(0);
  expect(doc.querySelectorAll('option')[1]?.textContent).toContain('Express &');
});
it('includes select controls in reachability and seed exclusions', () => {
  expect(renderActive(calc + '::::when[delivery]\n' + choices + '\n::::').messages.some(m => m.message.includes('only control'))).toBe(true);
  const source = calc + choices + '\n:::question{type=number}\n:answer[10]\n:::\n\n::quiz-submit[Check]{seed=delivery}';
  expect(renderActive(source).messages.some(m => m.message.includes('reader-editable'))).toBe(true);
});

it.each([true, false])('rejects options outside a numeric peer range independent of source order (%s)', first => {
  const numeric = ':edit{input=delivery max=20}';
  const result = renderActive(calc + (first ? choices + '\n' + numeric : numeric + '\n\n' + choices));
  expect(result.messages.some(m => m.message.includes('range of numeric controls'))).toBe(true);
  expect(result.html).not.toContain('<select');
});

it('wraps a :::select in its own paragraph (#184)', () => {
  const doc = new JSDOM(renderActive(calc + choices + '\n' + choices).html).window.document;
  const blocks = [...doc.querySelectorAll('p.active-control')];
  expect(blocks).toHaveLength(2);
  for (const block of blocks) expect(block.firstElementChild?.matches('label.active-input-select')).toBe(true);
});

const arrays = '```calc\ninput delivery = [10, 25] in 0..30\n```\n\n';
const list = choices.replace('input=delivery', 'input=delivery multiple size=3');
it('renders native list boxes with visible labels and the exact server selection', () => {
  const single = renderActive(calc + choices.replace('input=delivery', 'input=delivery size=3'));
  expect(single.messages).toEqual([]);
  expect(new JSDOM(single.html).window.document.querySelector('select')).toMatchObject({ size: 3, multiple: false, value: '10' });
  const result = renderActive(arrays + list);
  expect(result.messages).toEqual([]);
  const select = new JSDOM(result.html).window.document.querySelector('select')!;
  expect(select).toMatchObject({ size: 3, multiple: true });
  expect(select.labels[0]?.textContent).toContain('Delivery');
  expect([...select.selectedOptions].map(option => option.value)).toEqual(['10', '25']);
  const empty = renderActive(arrays.replace('[10, 25]', '[]') + list.replace(' size=3', ''));
  expect(empty.messages).toEqual([]);
  expect(new JSDOM(empty.html).window.document.querySelector('select')!.selectedOptions).toHaveLength(0);
});

it.each(['0', '-1', '2.5', '257', '2e1', '""'])('rejects invalid list size %s at the control', size => {
  const result = renderActive(arrays + list.replace('size=3', 'size=' + size));
  expect(result.messages[0]).toMatchObject({ line: 5, column: 1, message: expect.stringContaining('size') });
  expect(result.html).not.toContain('<select');
});

it('enforces explicit array binding, shared domains and defaults', () => {
  expect(renderActive(calc + list).messages[0]?.message).toContain('array input');
  expect(renderActive(arrays + choices).messages[0]?.message).toContain('array input');
  expect(renderActive(arrays + list.replace('multiple', 'multiple=false')).messages[0]?.message).toContain('without a value');
  expect(renderActive(arrays + list.replace('value=25', 'value=24')).messages[0]?.message).toContain('default');
  const boxes = choices.replace(':::select', ':::checkbox').replace('value=0', 'value=5');
  for (const blocks of [[boxes, list], [list, boxes]]) {
    expect(renderActive(arrays + blocks.join('\n')).messages[0]?.message).toContain('same option values');
  }
});

it('applies array quiz restrictions before pruning hidden multiple selects', () => {
  const question = ':::::when[0]\n::::question{type=number}\n' + list + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n:::::\n';
  const result = renderActive(arrays + question, { quizManifest: true });
  expect(result.messages[0]).toMatchObject({ line: 7, column: 1, message: expect.stringContaining('quiz question:') });
  expect(result.quiz).toBeUndefined();
});
