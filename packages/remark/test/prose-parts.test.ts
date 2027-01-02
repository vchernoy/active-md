import type { Paragraph, Root, Text } from 'mdast';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import type { Directive } from '../src/directive-context.js';
import { isKnownName } from '../src/directive-names.js';
import { warnProseDirectives } from '../src/directive-warnings.js';
import { createHintReport } from '../src/hint-report.js';
import { createProcessor } from '../src/index.js';
import { findMisplaced, findTemplates } from '../src/prose-mistakes.js';
import { proseTexts } from '../src/prose-texts.js';
import { createSourcePlaces } from '../src/source-places.js';
import { warnUnknownDirective } from '../src/unknown-directives.js';

const parse = (source: string): Root => createProcessor().parse(source);

describe('the names of directives', () => {
  it('are known in any form and in any case', () => {
    expect(['edit', 'Slider', 'NOTE', 'quiz-submit', 'triangle', 'when'].map(isKnownName)).toEqual([true, true, true, true, true, true]);
    expect(['', 'whenever', 'foo', 'constructor'].map(isKnownName)).toEqual([false, false, false, false]);
  });
});

describe('the texts of the prose', () => {
  const texts = (source: string) => [...proseTexts(parse(source), source)];
  const values = (source: string) => texts(source).map(text => text.value);

  it('come in order, with their places', () => {
    expect(texts('a \\* **b**\n\n> c  ')).toEqual([
      { value: 'a * ', place: { line: 1, column: 1 }, span: { start: 0, end: 5, opensBlock: true } },
      { value: 'b', place: { line: 1, column: 8 }, span: { start: 7, end: 8, opensBlock: false } },
      { value: 'c', place: { line: 3, column: 3 }, span: { start: 14, end: 15, opensBlock: true } },
    ]);
  });

  it('are not in code, formulas, HTML or directives', () => {
    expect(values('a `b` $c$ <i>d</i> :value[e] f\n\n```\ng\n```\n\n$$\nh\n$$\n\n<div>i</div>\n\n::edit[j]{input=x}')).toEqual(['a ', ' ', ' ', 'd', ' ', ' f']);
  });

  it('are in the containers that hold prose, except for their titles', () => {
    for (const name of ['when', 'details', 'note', 'tip', 'warning', 'danger', 'important', 'exercise', 'question', 'controls']) expect(values(`:::${name}[title]\na\n:::`)).toEqual(['a']);
    for (const name of ['pie', 'bars', 'select', 'checkboxes', 'unknown']) expect(values(`:::${name}[title]\na\n:::`)).toEqual([]);
    expect(values('::::note\n:::pie\na\n:::\n- b\n::::')).toEqual(['b']);
  });

  it('in emphasis have no span, however deep they are', () => {
    expect(texts('*a **b*** **c**').map(text => [text.value, !!text.span])).toEqual([['a ', false], ['b', false], [' ', true], ['c', true]]);
  });

  it('can start where a block can: at the start of a paragraph, also in a list, and after a hard break', () => {
    const opens = (source: string) => texts(source).map(text => text.span?.opensBlock);
    expect([opens('a'), opens('- a'), opens('a\\\nb'), opens('*a* b')]).toEqual([[true], [true], [true, true], [undefined, false]]);
    expect([opens('- [ ] a'), opens('# a'), opens('| a |\n|---|')]).toEqual([[false], [false], [false]]);
  });

  it('are left out without a place, and have no span without offsets', () => {
    const point = { line: 2, column: 3 };
    const text = (position?: Text['position']): Paragraph => ({ type: 'paragraph', children: [{ type: 'text', value: 'a', ...(position ? { position } : {}) }] });
    const children = [text(), text({ start: point, end: point }), text({ start: { ...point, offset: 0 }, end: point }), text({ start: { ...point, offset: 0 }, end: { ...point, offset: 1 } })];
    expect([...proseTexts({ type: 'root', children }, 'a')]).toEqual([
      { value: 'a', place: point, span: undefined }, { value: 'a', place: point, span: undefined }, { value: 'a', place: point, span: { start: 0, end: 1, opensBlock: true } }]);
  });
});

describe('a misplaced directive', () => {
  const find = (source: string, { start = 0, end = source.length, opensBlock = false } = {}) =>
    [...findMisplaced(source, { start, end, opensBlock }, createSourcePlaces(source))].map(({ place, message }) => `${place.line}:${place.column} ${message}`);
  const ADVICE = 'in prose; put block directives at the start of a line';

  it('is an opener after other text', () => {
    expect(find('a ::slice[x]')).toEqual([`1:3 misplaced ::slice ${ADVICE}`]);
    expect(find('a\nb ::::note[x] (:::When{x}')).toEqual([`2:3 misplaced ::::note ${ADVICE}`, `2:16 misplaced :::When ${ADVICE}`]);
  });

  it('can be written inline if it has such a form', () => {
    expect(find('a ::Slider[x] ::meter[x]')).toEqual([`1:3 misplaced ::Slider ${ADVICE} or use :slider inline`, `1:15 misplaced ::meter ${ADVICE} or use :meter inline`]);
    // With more colons it was meant as a container.
    expect(find('a :::checkbox[x]')).toEqual([`1:3 misplaced :::checkbox ${ADVICE}`]);
  });

  it.each(['a :note[x]', 'a ::foo[x]', 'a ::note', 'a ::note{x}', 'a b::note[x]', 'a `::note[x]', 'a \\::note[x]', 'a &#58;::note[x]', 'a &colon;::note[x]', '::note[x]', '  > :::note[x]'])('is nothing else: %s', source => {
    expect(find(source)).toEqual([]);
  });

  it('is looked for in its part of the source, but the start of the line can be before that', () => {
    const source = 'a ::note[x] ::tip[x] ::tip[y]';
    expect(find(source, { start: 12, end: 20 })).toEqual([`1:13 misplaced ::tip ${ADVICE}`]);
    expect(find('> ::note[x]', { start: 2 })).toEqual([]);
    expect(find('- ::note[x]', { start: 2, opensBlock: true })).toEqual([`1:3 misplaced ::note ${ADVICE}`]);
  });

  it('isn\'t a failed :::when that starts where a block can', () => {
    expect([find('- :::when[x]', { start: 2, opensBlock: true }), find('- ::::when{x}', { start: 2, opensBlock: true })]).toEqual([[], []]);
    expect(find('- :::when[x]', { start: 2 })).toHaveLength(1);
    for (const other of ['- ::when[x]', '- :::WHEN[x]', '- a :::when[x]']) expect(find(other, { start: 2, opensBlock: true })).toHaveLength(1);
  });
});

describe('a {{…}} in prose', () => {
  const find = (text: string) => [...findTemplates(text, { line: 4, column: 10 })].map(({ place, message }) => `${place.line}:${place.column} ${message}`);
  const about = (expression: string) => `{{${expression}}} in prose is shown as literal text; use :value[${expression}] outside math`;

  it('is at its place: the column of the text counts on its first line only', () => {
    expect(find('a {{ n }} {{b}}\nc {{d}}')).toEqual([`4:12 ${about('n')}`, `4:20 ${about('b')}`, `5:3 ${about('d')}`]);
  });

  it('has up to 120 characters on one line', () => {
    expect([find(`{{${'x'.repeat(120)}}}`), find(`{{${'x'.repeat(121)}}}`), find('{{}}'), find('{{a\nb}}'), find('{{a}')].map(found => found.length)).toEqual([1, 0, 0, 0, 0]);
  });

  it('isn\'t one after a backslash or a backquote', () => {
    expect([find('\\{{a}}'), find('`{{a}}`')]).toEqual([[], []]);
  });
});

describe('the warnings about the prose', () => {
  const warnings = (source: string) => {
    const file = new VFile(source);
    warnProseDirectives(parse(source), file);
    return file.messages;
  };

  it('are about the openers of a text first, then about its {{…}}', () => {
    expect(warnings('{{a}} ::note[x] *::tip[x] {{b}}*').map(m => [m.column, m.reason.split(' ').slice(0, 2).join(' '), m.ruleId, m.source])).toEqual([
      [7, 'misplaced ::note', 'warning', 'active-md'], [1, '{{a}} in', 'warning', 'active-md'], [27, '{{b}} in', 'warning', 'active-md']]);
  });

  it('are at most 50, both kinds together', () => {
    expect(warnings('a ::note[x] {{b}}\n\n'.repeat(30)).map(m => m.reason.startsWith('misplaced'))).toEqual(Array.from({ length: 50 }, (_, i) => i % 2 === 0));
    expect(warnings(`a ${'::note[x] '.repeat(49)} {{b}} {{c}}`).at(-1)?.reason).toContain('{{b}}');
  });

  it('share the report of hints, which are errors unless it is told otherwise', () => {
    const file = new VFile('');
    createHintReport(file).report({ line: 1, column: 1 }, () => 'a');
    createHintReport(file, 'warning').report({ line: 1, column: 1 }, () => 'b');
    expect(file.messages.map(m => m.ruleId)).toEqual(['error', 'warning']);
  });
});

describe('an unknown directive', () => {
  const warn = (source: string) => {
    const found: string[] = [];
    const visit = (node: { type: string; children?: unknown[] }): void => {
      if (node.type.endsWith('Directive')) warnUnknownDirective(node as Directive, new VFile(source), (message, place) => { found.push(`${place?.line}:${place?.column} ${message}`); });
      for (const child of node.children ?? []) visit(child as typeof node);
    };
    visit(parse(source));
    return found;
  };

  it('is probably a typo of a name in the same form', () => {
    expect([warn('a :slidr[x]'), warn('::slidr[x]'), warn(':::nots\n:::')].flat()).toEqual([
      '1:3 unknown directive "slidr"; did you mean "slider"?', '1:1 unknown leaf directive "slidr"; did you mean "slider"?', '1:1 unknown container directive "nots"; did you mean "note"?']);
    expect([warn(':ed[x]'), warn(':zzzzzz[x]'), warn(':slidr')]).toEqual([[], [], []]);
  });

  it('can have an attribute that only the renderer knows', () => {
    expect([warn(':widget{input=n}'), warn(':widget{id=n}'), warn(':value{input=n}')]).toEqual([['1:1 unknown directive "widget" has ActiveMD attribute "input"; check the spelling'], [], []]);
  });

  it('isn\'t one right after a word or a closing mark', () => {
    for (const before of ['a', '1', ')', '"', '[a]']) expect(warn(`${before}:slidr[x]`)).toEqual([]);
    for (const before of ['', ' ', '(', '-']) expect(warn(`${before}:slidr[x]`)).toHaveLength(1);
  });
});
