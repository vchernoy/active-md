import { expect, test } from 'vitest';
import { enterEdit, fenceLanguageAt, indentedNewline } from '../src/auto-indent';

function applyAt(marked: string) {
  const start = marked.indexOf('|');
  const end = marked.lastIndexOf('|');
  if (start < 0) throw new Error('missing caret marker');
  const hasSelection = end !== start;
  const text = marked.replaceAll('|', '');
  const selEnd = hasSelection ? end - 1 : start;
  return { edit: enterEdit(text, start, selEnd), text, start, end: selEnd };
}

test.each([
  ['  abc|', '\n  '],
  ['\t  abc|', '\n\t  '],
  ['  ab|cd', '\n  '],
  ['  |  xyz', '\n  '],
  ['   |', '\n   '],
  ['   previous\n|', undefined],
  ['previous\n\t|next', '\n\t'],
  ['|    x', undefined],
  ['no indent|', undefined],
  ['  - a paragraph|', '\n  '],
  ['  previous\n  next|', '\n  '],
])('inherits leading spaces/tabs before the caret: %s', (marked, expected) => {
  const start = marked.indexOf('|');
  expect(indentedNewline(marked.replace('|', ''), start)).toBe(expected);
});

test('fenceLanguageAt tracks CommonMark backtick and tilde fences', () => {
  const doc = [
    'outside',
    '```calc title="demo"',
    'x = 1',
    '```',
    'between',
    '~~~~python',
    '```calc',
    'y = 2',
    '~~~~',
    'after',
  ].join('\n');
  const lineStart = (needle: string) => doc.indexOf(needle);
  expect(fenceLanguageAt(doc, lineStart('outside'))).toBeUndefined();
  expect(fenceLanguageAt(doc, lineStart('```calc title'))).toBeUndefined();
  expect(fenceLanguageAt(doc, lineStart('x = 1'))).toBe('calc');
  expect(fenceLanguageAt(doc, lineStart('```\nbetween'))).toBeUndefined();
  expect(fenceLanguageAt(doc, lineStart('between'))).toBeUndefined();
  expect(fenceLanguageAt(doc, lineStart('y = 2'))).toBe('python');
  expect(fenceLanguageAt(doc, lineStart('after'))).toBeUndefined();
});

test.each([
  ['```calc\nfn f(x) {|\n```', { text: '\n    ' }],
  ['```calc\n  if x > 0 {|\n```', { text: '\n      ' }],
  ['```calc\n\tfn g(x) {|\n```', { text: '\n\t\t' }],
  ['```calc\nfn f(x) {|}\n```', { text: '\n    \n', caretOffset: 5 }],
  ['```calc\n  if c {|} else { 0 }\n```', { text: '\n      \n  ', caretOffset: 7 }],
  ['```calc\n  s = "hello {"|\n```', { text: '\n  ' }],
  ['```calc\n  s = "quote \\"{"|\n```', { text: '\n  ' }],
  ['```calc\n  s = "a\\\\" {|\n```', { text: '\n      ' }],
  ['```calc\n  x = 1 // open {\n```'.replace('\n```', '|\n```'), { text: '\n  ' }],
  ['```calc\nr = { a: 1 }|\n```', undefined],
  ['```python\nif x {|\n```', undefined],
  ['```python\n  def f(): {|\n```', { text: '\n  ' }],
  ['plain line with {|\n', undefined],
  ['```calc|\n', undefined],
])('enterEdit Calc brace indentation: %j', (marked, expected) => {
  expect(applyAt(marked).edit).toEqual(expected);
});

test.each([
  ['- first item|', { text: '\n- ' }],
  ['  * nested|', { text: '\n  * ' }],
  ['+ plus|', { text: '\n+ ' }],
  ['1. one|', { text: '\n2. ' }],
  ['  9) nine|', { text: '\n  10) ' }],
  ['999999999. max|', { text: '\n999999999. ' }],
  ['- [ ] todo|', { text: '\n- [ ] ' }],
  ['  - [x] done|', { text: '\n  - [ ] ' }],
  ['- |', { replaceStart: 0, replaceEnd: 2, text: '' }],
  ['- |   ', { replaceStart: 0, replaceEnd: 5, text: '' }],
  ['  1. |', { replaceStart: 0, replaceEnd: 5, text: '' }],
  ['- [ ] |', { replaceStart: 0, replaceEnd: 6, text: '' }],
  ['  - |item', { text: '\n  - ' }],
  ['  -| item', { text: '\n  ' }],
  ['- - -|', undefined],
  ['---|', undefined],
  ['***|', undefined],
  ['___|', undefined],
  ['===|', undefined],
  ['```python\n- not a list|\n```', undefined],
  ['```calc\n  - not a list|\n```', { text: '\n  ' }],
])('enterEdit Markdown list continuation and exit: %j', (marked, expected) => {
  expect(applyAt(marked).edit).toEqual(expected);
});
