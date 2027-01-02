// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { conditionLines } from '../src/reader-text-conditions';
import { reading } from './reading-fixture';

function lines(html: string) {
  const { doc, read } = reading(html);
  return conditionLines(doc, read);
}

it('says whether each condition holds, or why it was not checked', () => {
  expect(lines('<div data-active-when="a >\n 1">x</div><div data-active-when="b" hidden>x<div data-active-when="inner">x</div></div>'
    + '<div data-active-when="deep" data-active-when-disabled="true">x</div>'))
    .toEqual(['a > 1: yes', 'b: no', 'inner: not checked, it is inside a hidden part', 'deep: not checked, it is nested too deeply']);
});

it('shows the error of a condition, if the reader sees it', () => {
  expect(lines('<div data-active-when="1 / a" data-active-when-id="1" hidden></div><p data-active-when-error="1">⚠ division by zero</p>'
    + '<div data-active-when="1 / b" data-active-when-id="2" hidden></div><p data-active-when-error="2" hidden>⚠ old</p>'))
    .toEqual(['1 / a: ⚠ division by zero', '1 / b: no']);
});

it('says a repeated condition once, from a place where it was checked', () => {
  const hidden = '<div hidden><div data-active-when="a"></div></div>', yes = '<div data-active-when="a"></div>', no = '<div data-active-when="a" hidden></div>';
  expect(lines(hidden + yes + no)).toEqual(['a: yes']);
  expect(lines(no + yes + hidden)).toEqual(['a: no']);
  expect(lines(hidden + hidden)).toEqual(['a: not checked, it is inside a hidden part']);
});

it('leaves the conditions of a quiz out', () => {
  expect(lines('<div data-active-question><div data-active-when="answer"></div></div><div data-active-quiz-group><div data-active-when="b"></div></div>')).toEqual([]);
});
