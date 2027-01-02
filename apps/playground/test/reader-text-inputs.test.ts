// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { inputLines } from '../src/reader-text-inputs';
import { reading } from './reading-fixture';

type Options = Parameters<typeof reading>[1] & { hasQuiz?: boolean; hidden?: string[] };
function lines(html: string, { hasQuiz = false, hidden, ...options }: Options) {
  const { doc, page, read } = reading(html, options);
  return inputLines(doc, page, read, { hasQuiz, hidden: hidden && new Set(hidden) });
}

it('writes exact values as Calc does', () => {
  expect(lines('', { inputs: { a: 1234.5, b: 'x "y"\n', c: [[1, 2], [3]], d: { years: 30, p: { q: 1 } } } }))
    .toEqual(['a = 1234.5', 'b = "x \\"y\\"\\n"', 'c = [[1, 2], [3]]', 'd = {years: 30, p: {q: 1}}']);
});

it('adds the default of a changed input, of every kind', () => {
  const program = { inputs: [{ name: 'a', default: 1 }, { name: 'same', default: 2 }], textInputs: [{ name: 'b', default: 'x' }], arrayInputs: [{ name: 'c', default: [1] }], recordInputs: [{ name: 'd', default: { k: 1 } }] };
  expect(lines('', { program, inputs: { a: 2, same: 2, b: 'y', c: [1, 2], d: { k: 2 } } }))
    .toEqual(['a = 2   (default 1)', 'same = 2', 'b = "y"   (default "x")', 'c = [1, 2]   (default [1])', 'd = {k: 2}   (default {k: 1})']);
});

const label = (name: string, text: string, rest = '') => `<label ${rest}><span class="active-input-label">${text}</span><input data-active-input="${name}"></label>`;
it('names an input by its label, and not by its own name', () => {
  expect(lines(label('a', 'Price') + label('b', 'b') + '<input data-active-input="c" aria-label=" Spoken  name ">', { inputs: { a: 1, b: 2, c: 3 } }))
    .toEqual(['a = 1   (Price)', 'b = 2', 'c = 3   (Spoken name)']);
});

it('adds the units, from any control of the input', () => {
  const units = '<label><span class="active-edit-prefix">$</span><input data-active-input="a"><span class="active-edit-suffix">a month</span></label>';
  expect(lines(label('a', 'Price') + units, { inputs: { a: 1 } })).toEqual(['a = 1   (Price, $ a month)']);
  expect(lines(units, { inputs: { a: 1 } })).toEqual(['a = 1   ($ a month)']);
});

it('prefers the label that the reader sees', () => {
  expect(lines(`<div hidden>${label('a', 'Hidden')}</div>${label('a', 'Shown')}`, { inputs: { a: 1 } })).toEqual(['a = 1   (Shown)']);
  expect(lines(`<div hidden>${label('a', 'Hidden')}</div>`, { inputs: { a: 1 } })).toEqual(['a = 1   (Hidden)']);
});

it('names the choice that was made', () => {
  const html = '<label class="active-toggle"><input type="checkbox" checked data-active-input="a">Fees</label><label class="active-toggle"><input type="checkbox" data-active-input="b">b</label>'
    + '<label><span class="active-input-label">Plan</span><select data-active-input="c"><option>Basic</option><option selected>Premium</option></select></label>'
    + '<fieldset data-active-input="d"><legend>Extras</legend><label><input type="checkbox" checked>One</label><label><input type="checkbox">Two</label><label><input type="checkbox" checked>Three</label></fieldset>'
    + '<select data-active-input="e"><option selected>5</option></select>';
  expect(lines(html, { inputs: { a: 1, b: 0, c: 2, d: [1, 3], e: 5 } }))
    .toEqual(['a = 1   (Fees: on)', 'b = 0   (off)', 'c = 2   (Plan: Premium)', 'd = [1, 3]   (Extras: One, Three)', 'e = 5']);
});

it('leaves out what can give a quiz answer away', () => {
  const html = `${label('a', 'A')}<div data-active-question>${label('b', 'B')}</div><div hidden>${label('d', 'D')}</div>`;
  const inputs = { a: 1, b: 2, c: 3, d: 4 };
  expect(lines(html, { inputs, hasQuiz: true })).toEqual(['a = 1   (A)', 'd = 4   (D)']);
  expect(lines(html, { inputs, hasQuiz: true, hidden: ['a'] })).toEqual(['d = 4   (D)']);
  expect(lines(label('a', 'A'), { inputs, hidden: ['b'] })).toEqual(['a = 1   (A)', 'c = 3', 'd = 4']);
});
