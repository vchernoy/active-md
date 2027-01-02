import { parse } from '@vchernoy/calc';
import type { Element, ElementContent } from 'hast';
import { describe, expect, it } from 'vitest';
import { choosesSeveral, readChoiceControl, type ChoiceKind } from '../src/choice-attributes.js';
import { domainGap, domainProblem, optionsProblem, showChoice, type OfferedValue } from '../src/choice-check.js';
import { findChoiceInput, noChoiceInputMessage } from '../src/choice-input.js';
import { choiceMarkup, type ChoiceView } from '../src/choice-markup.js';
import { allowedValues } from '../src/choice-values.js';
import { renderActive } from '../src/index.js';
import type { ChoiceValue } from '../src/option-rows.js';
import { createSharedChoices } from '../src/shared-choices.js';

const KINDS: readonly ChoiceKind[] = ['radio', 'select', 'multiple select', 'checkbox'];
const ACTIONS = ['apply', 'require', 'message'];

describe('the attributes of a control with options', () => {
  const read = (directive: string, attrs: Record<string, string | null> = {}) => readChoiceControl(directive, { input: 'n', ...attrs }, ACTIONS);

  it('say which control it is', () => {
    expect(['radio', 'select', 'checkbox'].map(name => read(name, { options: 'rows', apply: '{ n: value }' }))).toEqual([
      { kind: 'radio', size: undefined }, { kind: 'select', size: undefined }, { kind: 'checkbox', size: undefined }]);
    expect(read('select', { multiple: '' })).toEqual({ kind: 'multiple select', size: undefined });
    expect(KINDS.map(choosesSeveral)).toEqual([false, false, true, true]);
  });

  it('give a select its size', () => {
    expect(['1', '99', '256'].map(size => read('select', { size }))).toEqual([1, 99, 256].map(size => ({ kind: 'select', size })));
    expect(read('select', { size: '4', multiple: '' })).toEqual({ kind: 'multiple select', size: 4 });
  });

  it.each(['', '0', '257', '999', '1000', '01', '2.5', ' 3', '-1', '0x10', null])('have no other size: %j', size => {
    expect(read('select', { size })).toEqual({ problem: 'select size must be an integer from 1 to 256' });
  });

  it('are those that the control knows', () => {
    const select = 'select accepts only input, options, size, multiple, apply, require, message; defaults belong in calc';
    const radio = 'radio accepts only input, options, apply, require, message; defaults belong in calc';
    const checkbox = 'checkbox accepts only input=, options=, apply=, require= and message=; defaults belong in calc';
    expect([read('select', { value: '1' }), read('radio', { value: '1' }), read('checkbox', { value: '1' })]).toEqual([select, radio, checkbox].map(problem => ({ problem })));
    for (const attrs of [{ size: '3' }, { multiple: '' }]) expect([read('radio', attrs), read('checkbox', attrs)]).toEqual([{ problem: radio }, { problem: checkbox }]);
  });

  it('give the first problem', () => {
    const multiple = { problem: 'use multiple without a value for an array input' };
    expect([read('select', { multiple: 'yes' }), read('select', { multiple: null })]).toEqual([multiple, multiple]);
    expect(read('select', { multiple: 'yes', size: '0' })).toEqual({ problem: 'select size must be an integer from 1 to 256' });
    expect(read('select', { multiple: 'yes', size: '0', value: '1' })).toEqual({ problem: expect.stringContaining('select accepts only') });
  });
});

const program = parse([{ id: 'c', text: `
input n = 3 in 0..10
input free = 7
input d = 15 in [10, 15, 20]
input s = "abc" in string[1..5]
input t = "a" in ["a", "b"]
input ks = [1, 2] in [1, 2, 3]
input kr = [1] in 0..5
input kc = [5] in array[..3] of [5, 10, 20]
input kn = [1] in array[..3] of 0..10
input ts = ["a"] in ["a", "b"]
input tc = ["a"] in array[..2] of ["a", "b", "c"]
input tl = ["ab"] in array[..3] of string[1..3]
input records = [{ x: 1 }]
input nested = [[1], [2]]
k = 4
` }]);
if (program.diagnostics.length) throw new Error('invalid fixture');
const inputs = { program, textInputs: new Map(program.textInputs!.map(input => [input.name, input])) };

describe('the input of a control with options', () => {
  it('is a number or a string for one value, and an array for several', () => {
    const found = (kind: ChoiceKind) => ['n', 't', 'ks', 'ts', 'k', ''].map(name => findChoiceInput(kind, name, inputs)?.name);
    for (const kind of ['radio', 'select'] as const) expect(found(kind)).toEqual(['n', 't', undefined, undefined, undefined, undefined]);
    for (const kind of ['multiple select', 'checkbox'] as const) expect(found(kind)).toEqual([undefined, undefined, 'ks', 'ts', undefined, undefined]);
  });

  it.each<[ChoiceKind, string, string]>([
    ['radio', 'ks', '"ks" is an array input; a radio edits one number, so use :::checkbox'],
    ['select', 'ts', '"ts" is an array input; a select edits one string, so use :::checkbox'],
    ['radio', 'k', 'radio input= must name a declared calc input'],
    ['select', '', 'select input= must name a declared calc input'],
    ['checkbox', 'n', '"n" is a number input; a checkbox group needs an array input, such as input n = []'],
    ['multiple select', 'n', '"n" is a number input; a multiple select needs an array input, such as input n = []'],
    ['checkbox', 't', '"t" is a string input; a checkbox group needs an array input, so use :::radio or :::select for one string'],
    ['multiple select', 't', '"t" is a string input; a multiple select needs an array input, so use :::radio or :::select for one string'],
    ['checkbox', 'k', 'checkbox input= must name a calc array input, such as input extras = []'],
    ['multiple select', '', 'multiple select input= must name a calc array input, such as input extras = []'],
  ])('is explained when a %s can\'t edit %j', (kind, name, message) => {
    expect(noChoiceInputMessage(kind, name, inputs)).toBe(message);
  });

  it('can be looked for in a document without arrays or strings', () => {
    const none = { program: { inputs: [] }, textInputs: new Map() };
    expect(KINDS.map(kind => findChoiceInput(kind, 'n', none))).toEqual([undefined, undefined, undefined, undefined]);
    expect(noChoiceInputMessage('radio', 'n', none)).toBe('radio input= must name a declared calc input');
  });
});

describe('what may be chosen', () => {
  const allowed = (name: string, kind: ChoiceKind = 'checkbox') => allowedValues(kind, (findChoiceInput('radio', name, inputs) ?? findChoiceInput('checkbox', name, inputs))!);
  const numbers = { strings: false, members: undefined, range: undefined, constraint: undefined }, strings = { ...numbers, strings: true };

  it('is the range or the list of a number', () => {
    expect(allowed('n')).toEqual({ ...numbers, range: { min: 0, max: 10 }, defaults: [3] });
    expect(allowed('free')).toEqual({ ...numbers, defaults: [7] });
    // The range of an input with a list only bounds it.
    expect(allowed('d')).toEqual({ ...numbers, members: [10, 15, 20], defaults: [15] });
  });

  it('is the list or the constraint of a string', () => {
    expect(allowed('s')).toEqual({ ...strings, constraint: { kind: 'string', size: { min: 1, max: 5 } }, defaults: ['abc'] });
    expect(allowed('t')).toEqual({ ...strings, members: ['a', 'b'], defaults: ['a'] });
  });

  it('is what the members of an array can be', () => {
    expect(allowed('ks')).toEqual({ ...numbers, members: [1, 2, 3], defaults: [1, 2] });
    expect(allowed('kr')).toEqual({ ...numbers, range: { min: 0, max: 5 }, defaults: [1] });
    expect(allowed('kn')).toMatchObject({ strings: false, members: undefined, range: { min: 0, max: 10 }, defaults: [1] });
    expect(allowed('tl')).toEqual({ ...strings, constraint: { kind: 'string', size: { min: 1, max: 3 } }, defaults: ['ab'] });
  });

  it('is the same for the two ways to list the members', () => {
    expect(allowed('kc')).toEqual({ ...numbers, members: [5, 10, 20], defaults: [5] });
    expect(allowed('ts')).toEqual({ ...strings, members: ['a', 'b'], defaults: ['a'] });
    expect(allowed('tc')).toEqual({ ...strings, members: ['a', 'b', 'c'], defaults: ['a'] });
  });

  it('is nothing for an array of records or of arrays', () => {
    expect(allowed('records')).toEqual({ problem: 'checkbox requires an array of numbers or strings' });
    expect(allowed('nested', 'multiple select')).toEqual({ problem: 'multiple select requires an array of numbers or strings' });
  });
});

/** Options on lines 1, 2, … */
const offer = (...values: ChoiceValue[]): OfferedValue[] => values.map((value, i) => ({ value, node: { position: { start: { line: i + 1, column: 1 } } } }));
const placed = (found: ReturnType<typeof optionsProblem>) => found && [found.problem, found.where?.position?.start.line];

describe('the options of a control', () => {
  const problem = (values: ChoiceValue[], rules: Partial<Parameters<typeof optionsProblem>[3]>, kind: ChoiceKind = 'radio') =>
    placed(optionsProblem(kind, 'x', offer(...values), { members: undefined, range: undefined, defaults: [], ...rules }));

  it('can be any different values that include the default', () => {
    expect(problem([3, 1, -2], { defaults: [1] })).toBeUndefined();
    expect(problem([0, 10], { range: { min: 0, max: 10 }, defaults: [0] })).toBeUndefined();
    expect(problem(['b', 'a', ''], { members: ['a', 'b', ''], defaults: ['a', 'b'] })).toBeUndefined();
    expect(problem([1], {})).toBeUndefined();
  });

  it.each(KINDS)('have a problem at the line of a %s that has it', kind => {
    expect(problem([1, 2, 1, 2], {}, kind)).toEqual([`${kind} option values must be unique`, 3]);
    expect(problem([0, -0], {}, kind)).toEqual([`${kind} option values must be unique`, 2]);
    expect(problem([1, 11, -1], { range: { min: 0, max: 10 } }, kind)).toEqual([`${kind} option is outside the calc input range`, 2]);
    expect(problem([1, 3, 4], { members: [1, 2] }, kind)).toEqual([`${kind} option 3 is not in the calc domain of x, [1, 2]`, 2]);
  });

  it('have a problem as a whole without a default', () => {
    expect(problem([1, 2], { defaults: [3] }, 'radio')).toEqual(['radio options must contain the calc default', undefined]);
    expect(problem(['1'], { defaults: [1] }, 'select')).toEqual(['select options must contain the calc default', undefined]);
    expect(problem([1, 2], { defaults: [1, 3, 4] }, 'checkbox')).toEqual(['checkbox options must include every member of the calc default; 3 is missing', undefined]);
    expect(problem(['a'], { defaults: ['a', 'b"'] }, 'multiple select')).toEqual(['multiple select options must include every member of the calc default; "b\\"" is missing', undefined]);
  });

  it('give the first problem: each option in turn, then the default, then the domain', () => {
    const range = { min: 0, max: 10 };
    expect(problem([1, 1, 99], { range, defaults: [5] })?.[1]).toBe(2);
    expect(problem([1, 99, 1], { range, defaults: [5] })).toEqual(['radio option is outside the calc input range', 2]);
    expect(problem([99, 1, 1], { members: [1, 2], defaults: [2] })).toEqual(['radio option values must be unique', 3]);
    expect(problem([99, 1], { members: [1, 2], defaults: [2] })).toEqual(['radio options must contain the calc default', undefined]);
  });
});

describe('the domain of an input', () => {
  const ten = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  it('has every option', () => {
    expect(domainProblem('checkbox', 'x', offer(0, 1), undefined)).toBeUndefined();
    expect(domainProblem('checkbox', 'x', offer(0, 1), [1, 0, 2])).toBeUndefined();
    expect(placed(domainProblem('checkbox', 'x', offer(0, 1, 2), [0]))).toEqual(['checkbox option 1 is not in the calc domain of x, [0]', 2]);
    expect(placed(domainProblem('select', 'x', offer('1'), ten))).toEqual(['select option "1" is not in the calc domain of x, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]', 1]);
    expect(placed(domainProblem('select', 'x', offer(0), [...ten, 11, 12]))).toEqual(['select option 0 is not in the calc domain of x, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, … 2 more]', 1]);
  });

  it('can have values without an option, for a warning', () => {
    expect([domainGap('radio', 'x', offer(1), undefined), domainGap('radio', 'x', offer(2, 1), [1, 2])]).toEqual([undefined, undefined]);
    expect(domainGap('radio', 'x', offer(2), [1, 2])).toBe('radio offers no option for [1] in the calc domain of x; readers can\'t choose it here');
    expect(domainGap('multiple select', 'x', offer('b'), ['a', 'b', 'c'])).toBe('multiple select offers no option for ["a", "c"] in the calc domain of x; readers can\'t choose them here');
    expect(domainGap('radio', 'x', [], [...ten, 11])).toBe('radio offers no option for [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, … 1 more] in the calc domain of x; readers can\'t choose them here');
  });

  it('has its values in messages as Calc writes them, and cuts a long string', () => {
    expect([1.5, -2, '1', 'a"b'].map(showChoice)).toEqual(['1.5', '-2', '"1"', '"a\\"b"']);
    expect([showChoice('x'.repeat(64)), showChoice('x'.repeat(65))]).toEqual([`"${'x'.repeat(64)}"`, `"${'x'.repeat(64)}…"`]);
  });
});

describe('the values that the controls of an input share', () => {
  const set = (...values: ChoiceValue[]) => new Set(values);

  it('are those of the first control, in any order', () => {
    const shared = createSharedChoices(new Set());
    expect([shared.get('n'), shared.conflict('radio', 'n', set(1, 2))]).toEqual([undefined, undefined]);
    shared.add('radio', 'n', set(1, 2));
    expect(shared.conflict('select', 'n', set(2, 1))).toBeUndefined();
    expect(shared.conflict('select', 'other', set(3))).toBeUndefined();
    expect([...shared.get('n')!]).toEqual([1, 2]);
  });

  it.each<[ChoiceKind, string]>([
    ['radio', 'radio and select controls sharing an input must have the same option values'],
    ['select', 'selects sharing an input must have the same option values'],
    ['multiple select', 'multiple select groups sharing an input must have the same option values'],
    ['checkbox', 'checkbox groups sharing an input must have the same option values'],
  ])('can\'t differ in a %s', (kind, message) => {
    const shared = createSharedChoices(new Set());
    shared.add(kind, 'n', set(1, 2));
    expect([set(1), set(1, 2, 3), set(1, 3), set('1', '2')].map(values => shared.conflict(kind, 'n', values))).toEqual([message, message, message, message]);
    // A control that isn't entered decides nothing.
    expect(shared.conflict(kind, 'n', set(1, 2))).toBeUndefined();
  });

  it.each<[ChoiceKind, ChoiceKind, string]>([
    ['radio', 'select', 'radio and select controls'],
    ['select', 'radio', 'radio and select controls'],
    ['checkbox', 'multiple select', 'checkbox groups and multiple selects'],
    ['multiple select', 'checkbox', 'checkbox groups and multiple selects'],
  ])('can\'t differ in a %s and a %s: the message names both', (first, second, controls) => {
    const shared = createSharedChoices(new Set());
    shared.add(first, 'n', set(1, 2));
    const message = `${controls} sharing an input must have the same option values`;
    expect(shared.conflict(second, 'n', set(1))).toBe(message);
    // Also when one of its own kind is between them.
    shared.add(second, 'n', set(1, 2));
    expect(shared.conflict(second, 'n', set(1))).toBe(message);
  });

  it('are 0 and 1 beside a checkbox, whichever comes first', () => {
    const message = 'radio and select controls sharing a checkbox input must offer exactly 0 and 1';
    const toggles = new Set<string>(), shared = createSharedChoices(toggles);
    expect(shared.toggleConflict('b')).toBeUndefined();
    shared.add('radio', 'b', set(1, 0));
    shared.add('radio', 'n', set(0, 1, 2));
    shared.add('select', 'm', set(0, 2));
    expect(['b', 'n', 'm'].map(name => shared.toggleConflict(name))).toEqual([undefined, message, message]);
    toggles.add('b').add('on');
    expect([set(0, 1), set(0), set(0, 1, 2), set('0', '1')].map(values => shared.conflict('radio', 'on', values))).toEqual([undefined, message, message, message]);
    // The checkbox is named first, as its rule says more.
    expect(shared.conflict('select', 'b', set(0))).toBe(message);
  });
});

describe('the markup of a control with options', () => {
  const view = (more: Partial<ChoiceView>): ChoiceView => ({
    kind: 'radio', size: undefined, name: 'n', title: 'Plan', options: [{ value: 0, label: 'None' }, { value: 2.5, label: 'Some' }], chosen: [2.5], action: {}, ...more,
  });
  const html = (node: ElementContent): unknown => (node.type === 'text' ? node.value : node.type === 'element' ? [node.tagName, Object.entries(node.properties), ...node.children.map(html)] : undefined);

  it.each(['radio', 'checkbox'] as const)('is a fieldset with a %s button for each option', kind => {
    const box = (value: string, checked: boolean) => ['input', [['type', kind], ['value', value], ['checked', checked]]];
    expect(html(choiceMarkup(view({ kind, action: { dataActiveApply: '{ n: value }' } })))).toEqual([
      'fieldset', [['className', [`active-input-${kind}`]], ['dataActiveInput', 'n'], ['dataActiveApply', '{ n: value }']],
      ['legend', [], 'Plan'], ['label', [], box('0', false), 'None'], ['label', [], box('2.5', true), 'Some'],
    ]);
  });

  // The order of the attributes is that of the HTML.
  it('is a labelled list for a select', () => {
    const select = (more: Partial<ChoiceView>) => html((choiceMarkup(view({ kind: 'select', ...more })).children as Element[])[1]!);
    const options = [['option', [['value', '0'], ['selected', false]], 'None'], ['option', [['value', '2.5'], ['selected', true]], 'Some']];
    expect(html(choiceMarkup(view({ kind: 'select', options: [] })))).toEqual(['label', [['className', ['active-input', 'active-input-select']]],
      ['span', [['className', ['active-input-label']]], 'Plan'], ['select', [['dataActiveInput', 'n'], ['ariaLabel', 'Plan'], ['multiple', false]]]]);
    expect(select({ action: { dataActiveApply: 'a' }, size: 4 })).toEqual(['select', [['dataActiveInput', 'n'], ['dataActiveApply', 'a'], ['ariaLabel', 'Plan'], ['size', 4], ['multiple', false]], ...options]);
    expect(select({ kind: 'multiple select' })).toEqual(['select', [['dataActiveInput', 'n'], ['ariaLabel', 'Plan'], ['multiple', true]], ...options]);
  });

  it('marks every value that is chosen at the start, and tells strings from numbers', () => {
    const marked = (kind: ChoiceKind, chosen: ChoiceValue[]) => JSON.stringify(choiceMarkup(view({ kind, chosen }))).match(/"(checked|selected)":true/g)?.length ?? 0;
    expect(KINDS.map(kind => [marked(kind, []), marked(kind, [0, 2.5]), marked(kind, ['0'])])).toEqual(KINDS.map(() => [0, 2, 0]));
  });
});

const calc = '```calc\ninput n = 3 in 0..10\ninput b = 0 in 0..1\ninput d = 1 in [0, 1, 2]\ninput ks = [1] in [1, 2]\n```\n\n';
const messages = (source: string) => renderActive(calc + source).messages.map(message => `${message.line}: ${message.message}`);
const control = (opening: string, ...values: (number | string)[]) => `:::${opening}\n${values.map(value => `::option[O]{value="${value}"}`).join('\n')}\n:::\n`;

describe('a control with options and several mistakes', () => {
  it('shows the first one in the order of the checks', () => {
    // Each control has the mistakes of the next one, and one that is found earlier.
    expect([
      control('select{input=x size=0 multiple=yes}', 1), control('select{input=x multiple=yes}', 1), control('select{input=x}', 1), control('select{input=n}', 'nope'),
      control('select[S]{input=n}', 'nope', 1, 1), control('select[S]{input=n}', 1, 1, 99), control('select[S]{input=n}', 1, 99), control('select[S]{input=n}', 1),
    ].map(messages)).toEqual([
      ['8: select size must be an integer from 1 to 256'], ['8: use multiple without a value for an array input'], ['8: select input= must name a declared calc input'], ['8: select needs a nonempty bracket label'],
      ['9: option value needs a finite numeric constant (unknown name "nope")'], ['10: select option values must be unique'], ['10: select option is outside the calc input range'], ['8: select options must contain the calc default'],
    ]);
  });

  it('reads its label and then its options, but neither after an earlier mistake', () => {
    const label = 'control label: unknown name "nope"', value = 'option value needs a finite numeric constant (unknown name "nope")';
    expect(messages(control('checkbox[{{nope}}]{input=ks}', 'nope'))).toEqual([`8: ${label}`, `9: ${value}`]);
    expect(messages(control('checkbox[{{nope}}]{input=n}', 'nope'))).toEqual(['8: "n" is a number input; a checkbox group needs an array input, such as input n = []']);
    const labels = (title: string) => messages(`:::radio${title}{input=n}\n::option[{{nah}}]{value=3}\n:::`);
    expect(labels('[{{nope}}]')).toEqual([`8: ${label}`, '9: control label: unknown name "nah"']);
    expect(labels('[ ]')).toEqual(['8: radio needs a nonempty bracket label']);
  });

  it('has no :value in its label, and only the warning says so', () => {
    for (const kind of ['radio', 'select']) expect(messages(control(`${kind}[Pick :value[nope]]{input=n}`, 3))).toEqual(['8: :value does not run inside a label. Use {{constant}} for a fixed value or put :value beside the chart or control for a live result']);
  });

  it('is warned about a value without an option only if it is on the page', () => {
    const gap = (line: number, kind: string, values: string) => `${line}: ${kind} offers no option for ${values} in the calc domain of d; readers can't choose it here`;
    const radio = control('radio[R]{input=d}', 0, 1, 2);
    expect(messages(`${radio}\n${control('select[S]{input=d}', 0, 1)}`)).toEqual(['14: radio and select controls sharing an input must have the same option values']);
    expect(messages(`${control('select[S]{input=d}', 0, 1)}\n${control('select[S]{input=d}', 1, 0)}`)).toEqual([gap(8, 'select', '[2]'), gap(13, 'select', '[2]')]);
    expect(messages(`:checkbox[On]{input=d}\n\n${control('select[S]{input=d}', 1, 2)}`)).toEqual([
      gap(8, 'checkbox', '[2]'), '10: radio and select controls sharing a checkbox input must offer exactly 0 and 1']);
    expect(messages(`${radio}\n:checkbox[On]{input=d}`)).toEqual(['14: radio and select controls sharing a checkbox input must offer exactly 0 and 1']);
  });

  it('is compared with a checkbox before the number boxes of its input are', () => {
    const box = ':edit{input=b}', radio = control('radio[R]{input=b}', 0), checkbox = ':checkbox[On]{input=b}';
    expect(messages([box, radio, checkbox].join('\n\n'))).toEqual(['15: radio and select controls sharing a checkbox input must offer exactly 0 and 1']);
  });

  it('doesn\'t decide the values for the others of its input', () => {
    const last = (kind: string, first: string, second: string) => messages(`${control(kind, ...first)}\n${control(kind, ...second)}`).slice(1);
    expect(last('radio[R]{input=n}', '122', '34')).toEqual([]);
    expect(last('radio[R]{input=n}', '12', '34')).toEqual([]);
    expect(last('checkbox[C]{input=ks}', '122', '12')).toEqual([]);
    expect(last('select[S]{input=ks multiple}', '19', '12')).toEqual([]);
    // Nor does a control in the way of a checkbox.
    expect(messages(`:checkbox[On]{input=b}\n\n${control('radio[R]{input=b}', 0)}\n${control('radio[R]{input=b}', 0, 1)}`)).toEqual(['10: radio and select controls sharing a checkbox input must offer exactly 0 and 1']);
  });

  it('has only a note if its input has an error of its own', () => {
    for (const opening of ['radio', 'select', 'checkbox', 'select{input=bad multiple}']) {
      const { html, messages } = renderActive(`\`\`\`calc\ninput bad = nope\n\`\`\`\n\n${control(opening.includes('{') ? opening : `${opening}{input=bad}`, 'nope')}`);
      expect([messages.map(message => message.line), html.includes('⚠ "bad" has an error')]).toEqual([[2], true]);
    }
  });
});

describe('a control with options on the page', () => {
  it('is a block of its own as a fieldset, and a paragraph as a select', () => {
    const { html, messages } = renderActive(calc + [control('radio[R]{input=n}', 3), control('select[S]{input=n size=2}', 3), control('checkbox[C]{input=ks}', 1, 2), control('select[M]{input=ks multiple}', 2, 1)].join('\n'));
    expect(messages).toEqual([]);
    expect(html.match(/(<p[^>]*>)?<(fieldset|label class="active-input)[^>]*>/g)).toEqual([
      '<fieldset class="active-input-radio" data-active-input="n">', '<p class="active-control"><label class="active-input active-input-select">',
      '<fieldset class="active-input-checkbox" data-active-input="ks">', '<p class="active-control"><label class="active-input active-input-select">',
    ]);
    expect(html.match(/<select[^>]*>/g)).toEqual(['<select data-active-input="n" aria-label="S" size="2">', '<select data-active-input="ks" aria-label="M" multiple>']);
  });
});
