// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { oneLine, resultText } from '../src/page-reading';
import { readerText } from '../src/reader-text';
import { reading } from './reading-fixture';

it('reads text as it is shown: on one line, without drawings and hidden parts', () => {
  const { doc, read } = reading('<p>  One\n<b>two</b> <svg><title>drawing</title></svg><i hidden>gone</i><!-- note -->three </p>');
  expect(read.text(doc)).toBe('One two three');
  expect([read.text(null), read.text(undefined)]).toEqual(['', '']);
});

it('reads a formula as TeX with its current values, not as it is drawn', () => {
  const { doc, read, evaluated } = reading('<p>So <span data-active-tex="x = {{a}} + {{b | int}}"><math>drawn</math></span>.</p>', { results: { a: 1234.5, b: 2 } });
  expect(read.text(doc)).toMatch(/^So \$x = .*1234\.5.* \+ .*2.*\$\.$/);
  expect(read.text(doc)).not.toContain('drawn');
  expect(evaluated).toEqual(['a', 'b', 'a', 'b']);
});

it('reads "(current)" only at a step that is', () => {
  const { doc, read } = reading('<ol><li class="active-flow-on">A<span class="active-flow-current"> (current)</span></li><li>B<span class="active-flow-current"> (current)</span></li></ol>');
  expect([...doc.querySelectorAll('li')].map(read.text)).toEqual(['A (current)', 'B']);
});

it('finds what is visible outside quizzes, in the document or in a part of it', () => {
  const { doc, read } = reading('<div id="part"><p>a</p><p hidden>b</p></div><div hidden><p>c</p></div><div data-active-question><p>d</p></div><div data-active-quiz-group><p>e</p></div><p>f</p>');
  const texts = (inside?: Element) => read.visible('p', inside).map(read.text);
  expect(texts()).toEqual(['a', 'f']);
  expect(texts(doc.querySelector('#part')!)).toEqual(['a']);
  expect([...doc.querySelectorAll('p')].map(read.isVisible)).toEqual([true, false, false, false, false, true]);
});

it('writes a result as the page does', () => {
  const format = (value: number) => value.toFixed(1);
  expect(resultText({ kind: 'value', value: 2 }, format)).toBe('2.0');
  expect(resultText({ kind: 'none' }, format)).toBe('—');
  expect(resultText({ kind: 'error', message: 'division by zero' }, format)).toBe('⚠ division by zero');
  expect(oneLine(' a\n\t b ')).toBe('a b');
});

// A page has one step limit (#661), so an expression that comes later can fail where an earlier one doesn't.
it('evaluates in the order of the text, and the title last', () => {
  const tex = (name: string) => `<span data-active-tex="{{${name}}}"></span>`;
  const { doc, page, evaluated } = reading(`<h1>${tex('title')}</h1><div data-active-chart="grid" data-active-grid="grid"><figcaption>${tex('caption')}</figcaption></div>`
    + `<div data-active-when="a" data-active-when-id="1"></div><p data-active-when-error="1">${tex('condition')}</p>${tex('value')}`);
  readerText(doc, page);
  expect(evaluated).toEqual(['title', 'caption', 'condition', 'value', 'condition', 'caption', 'title']);
});
