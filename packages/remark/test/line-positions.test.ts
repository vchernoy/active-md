import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const CALC = `\`\`\`calc
input n = 3 in 0..10
input d = 1 in [1, 2]
input t = "a" in ["a", "b"]
input u = "a" in string[1..2]
input ks = [1] in 0..3
input ts = ["a"] in ["a", "b"]
input hidden = 0 in 0..1
funds = [{ id: 1, t: "a", name: "A" }, { id: 2, t: "b", name: "B" }, { id: 2, t: "long", name: " " }]
far = [{ id: 1, t: "a", name: "A" }, { id: 99, t: "zz", name: "B" }]
bad = for i in range(0, 1) do { id: 1 / (1 - i), t: "a", name: "A" }
names = for i in range(0, 1) do { id: i, name: if 1 / (1 - i) > 0 then "A" else "B" }
twice = [{ id: 1, t: "a", name: "A" }, { id: 1, t: "a", name: "B" }]
\`\`\`

`;
/** The line of the chart or control: the first one after the calculations. */
const HEAD = CALC.split('\n').length;
const numberline = (...lines: string[]) => `:::numberline[T]{min=0 max=10}\n${lines.join('\n')}\n:::\n`;
const choice = (kind: string, input: string, ...lines: string[]) => `:::${kind}[T]{input=${input}}\n${lines.join('\n')}\n:::\n`;
const option = (value: string, label = 'L') => `::option[${label}]{value=${value}}`;
const TEMPLATE = '::option{value=row.id label=row.name}';
const TEXTS = '::option{value=row.t label=row.name}';
const errorsOf = (markdown: string) => renderActive(CALC + markdown, { locale: 'en-US' }).messages.map(m => [m.line! - HEAD, m.column, m.message]);

/** Each problem is in the line with this offset from the head of the chart or control; 0 is the head itself. */
type Case = [markdown: string, offset: number, message: string];

/** What the page shows is the same wherever the message points: the first problem, in place of the chart or control. */
function check(markdown: string, offset: number, message: string): void {
  const { html, messages } = renderActive(CALC + markdown, { locale: 'en-US' });
  expect(messages.map(m => [m.line! - HEAD, m.column, m.severity, m.message])).toEqual([[offset, 1, 'error', message]]);
  const page = new JSDOM(html).window.document;
  expect([...page.querySelectorAll('.active-error')].map(note => note.outerHTML)).toEqual([`<span class="active-error" role="note">⚠ ${message.replace(/&/g, '&amp;').replace(/>/g, '&gt;')}</span>`]);
  expect(page.querySelector('figure, select, fieldset, label')).toBeNull();
}
/** The author gets no message about a hidden branch. */
function checkHidden(markdown: string): void {
  expect(renderActive(`${CALC}::::when[hidden]\n${markdown}::::\n`, { locale: 'en-US' }).messages).toEqual([]);
}

describe('a mistake in a ::point or ::range is at its line (#872)', () => {
  const children = 'numberline children must be ::point[label]{value=…} or ::range[label]{from=… to=…}';
  const ok = '::point[Ok]{value=n}';
  it.each<Case>([
    [numberline(ok, 'text'), 2, children],
    [numberline(ok, '::bar[B]{value=1}'), 2, children],
    [numberline(ok, '::point[B]{value=1 size=2}'), 2, 'a point accepts only value and color'],
    [numberline(ok, '::range[B]{value=1}'), 2, 'a range accepts only from, to and color'],
    [numberline(ok, '::point[B]{value=1 color=9}'), 2, 'point color must be a whole number from 1 to 8'],
    [numberline(ok, '::range[B]{from=0 to=1 color=red}'), 2, 'range color must be a whole number from 1 to 8'],
    [numberline(ok, '::point[]{value=1}'), 2, 'each point needs a nonempty bracket label'],
    [numberline(ok, '::range[]{from=0 to=1}'), 2, 'each range needs a nonempty bracket label'],
    [numberline(ok, '::point[B]'), 2, 'point "B" value needs a calc expression'],
    [numberline(ok, ok, '::range[B]{from=0}'), 3, 'range "B" to needs a calc expression'],
    [numberline(ok, '::point[B]{value=nope}'), 2, 'point "B" value: unknown name "nope"'],
    [numberline(ok, '::range[B]{from=nope to=nope}'), 2, 'range "B" from: unknown name "nope"'],
  ])('(%#)', (markdown, offset, message) => {
    check(markdown, offset, message);
    checkHidden(markdown);
  });

  it('and only the first one is reported', () => {
    check(numberline(ok, '::point[B]{value=nope}', '::point[]{value=1}', '::range[C]{from=nope}'), 2, 'point "B" value: unknown name "nope"');
  });

  it.each<Case>([
    [':::numberline[T]{min=0 max=10}\n:::\n', 0, 'numberline needs 1 to 24 points or ranges'],
    [numberline(...Array.from({ length: 25 }, () => ok)), 0, 'numberline needs 1 to 24 points or ranges'],
    [numberline('::point[B]{value=nope}').replace('max=10', 'max=0'), 0, 'min must be less than max (got 0 and 0)'],
    [numberline('::point[B]{value=nope}').replace('[T]', '[]'), 0, 'numberline needs a nonempty bracket title, e.g. :::numberline[Fractions]{min=0 max=1}'],
  ])('a mistake in the number line itself stays at its first line (%#)', check);

  it('the limit of the document stays at the first line of the number line', () => {
    const full = Array.from({ length: 27 }, () => numberline(...Array.from({ length: 24 }, () => ok)).replace('max=10', 'max=49 ticks=1')).join('\n');
    const message = 'document exceeds 2000 number-line ticks and marks in total';
    expect(errorsOf(full)).toEqual([]);
    expect(errorsOf(`${full}\n${numberline(ok)}`)).toEqual([[27 * 27, 1, message]]);
  });
});

describe('a mistake in an ::option is at its line (#872)', () => {
  const numbers = 'each option needs a nonempty label and finite numeric value only';
  const texts = 'each option needs a nonempty label and a string value only';
  it.each<Case>([
    ...(['select', 'radio'] as const).flatMap((kind): Case[] => [
      [choice(kind, 'n', option('3'), 'text'), 2, `${kind} children must be ::option[label]{value=number}`],
      [choice(kind, 't', option('a'), '::item[B]{value=b}'), 2, `${kind} children must be ::option[label]{value=text}`],
      [choice(kind, 'n', option('3'), '::option[B]'), 2, numbers],
      [choice(kind, 'n', option('3'), option('4', '')), 2, numbers],
      [choice(kind, 'n', option('3'), '::option[B]{value=4 color=1}'), 2, numbers],
      [choice(kind, 't', option('a'), '::option[B]{value=b color=1}'), 2, texts],
      [choice(kind, 't', option('a'), option(`"${'b'.repeat(4097)}"`)), 2, 'option needs a valid string up to 4096 UTF-8 bytes'],
      [choice(kind, 't', option('a'), option('""', '{{value}}')), 2, 'each option needs a nonempty label'],
      [choice(kind, 't', option('a'), option('"b&#10;c"')), 2, 'option needs a valid single-line string up to 4096 UTF-8 bytes'],
      [choice(kind, 'n', option('3'), option('nope')), 2, 'option value needs a finite numeric constant (unknown name "nope")'],
      [choice(kind, 'n', option('3'), option('4'), option('3')), 3, `${kind} option values must be unique`],
      [choice(kind, 't', option('a'), option('b'), option('a')), 3, `${kind} option values must be unique`],
      [choice(kind, 'n', option('3'), option('4'), option('99')), 3, `${kind} option is outside the calc input range`],
      [choice(kind, 'd', option('1'), option('2'), option('3')), 3, `${kind} option 3 is not in the calc domain of d, [1, 2]`],
      [choice(kind, 't', option('zz'), option('a')), 1, `${kind} option "zz" is not in the calc domain of t, ["a", "b"]`],
    ]),
    ...([['checkbox', ''], ['select', ' multiple']] as const).flatMap(([name, multiple]): Case[] => {
      const kind = multiple ? 'multiple select' : 'checkbox';
      const group = (input: string, ...lines: string[]) => choice(name, input + multiple, ...lines);
      return [
        [group('ks', option('1'), 'text'), 2, `${kind} children must be ::option[label]{value=number}`],
        [group('ks', option('1'), '::option[B]'), 2, numbers],
        [group('ks', option('1'), option('2'), option('1')), 3, `${kind} option values must be unique`],
        [group('ks', option('1'), option('99')), 2, `${kind} option is outside the calc input range`],
        [group('ts', option('a'), option('b'), option('zz')), 3, `${kind} option "zz" is not in the calc domain of ts, ["a", "b"]`],
      ];
    }),
  ])('(%#)', (markdown, offset, message) => {
    check(markdown, offset, message);
    checkHidden(markdown);
  });

  it.each(['select', 'radio'])('so is a value that breaks a constraint of the input: %s', kind => {
    expect(errorsOf(choice(kind, 'u', option('a'), option('long'), option('longer')))).toEqual([[2, 1, expect.stringContaining('string length')]]);
  });

  it('so is the warning about two spellings of one text: at the second', () => {
    const { messages } = renderActive(CALC + choice('radio', 'u', option('a'), option('"\u00e9"'), option('b'), option('"e\u0301"'), option('"\u00e9 "')), { locale: 'en-US' });
    expect(messages.map(m => [m.line! - HEAD, m.column, m.severity, m.message])).toEqual([[4, 1, 'warning', expect.stringContaining('radio options 2 and 4 have values that are the same text')]]);
  });

  it('and only the first one is reported', () => {
    check(choice('select', 'd', option('1'), option('8'), option('9')), 2, 'select option 8 is not in the calc domain of d, [1, 2]');
    check(choice('select', 'n', option('3'), option('nope'), 'text', option('3')), 2, 'option value needs a finite numeric constant (unknown name "nope")');
    // Every option is read before their values are compared.
    check(choice('select', 'n', option('3'), option('3'), option('99'), 'text'), 4, 'select children must be ::option[label]{value=number}');
  });

  it.each<Case>([
    [':::select[T]{input=n}\n:::\n', 0, 'select needs 1 to 256 options'],
    [choice('radio', 'n', ...Array.from({ length: 257 }, () => option('nope'))), 0, 'radio needs 1 to 256 options'],
    [choice('radio', 'n', option('4'), option('5')), 0, 'radio options must contain the calc default'],
    [choice('checkbox', 'ks', option('2')), 0, 'checkbox options must include every member of the calc default; 1 is missing'],
    [choice('select', 'n size=0', option('nope')), 0, 'select size must be an integer from 1 to 256'],
    [choice('select', 'n', option('nope')).replace('[T]', '[]'), 0, 'select needs a nonempty bracket label'],
  ])('a mistake in the control itself stays at its first line (%#)', check);

  it('controls that disagree and a value that no option offers stay at the control', () => {
    const select = (...values: string[]) => choice('select', 'n', ...values.map(value => option(value)));
    expect(errorsOf(`${select('3', '4')}\n${select('3', '5')}`)).toEqual([[5, 1, 'selects sharing an input must have the same option values']]);
    expect(errorsOf(`${choice('checkbox', 'ks', option('1'))}\n${choice('checkbox', 'ks', option('1'), option('2'))}`)).toEqual([[4, 1, 'checkbox groups sharing an input must have the same option values']]);
    expect(errorsOf(`${select('3', '9')}\n::edit[N]{input=n max=5}\n`)).toEqual([[0, 1, 'select options must fit the range of numeric controls sharing its input']]);
    expect(errorsOf(`:checkbox[H]{input=hidden}\n\n${choice('radio', 'hidden', option('0'))}`)).toEqual([[2, 1, 'radio and select controls sharing a checkbox input must offer exactly 0 and 1']]);
    expect(errorsOf(choice('radio', 't', option('a')))).toEqual([[0, 1, 'radio offers no option for ["b"] in the calc domain of t; readers can\'t choose it here']]);
  });
});

describe('with options=, what the template says or reads is at the template, and the array at the control (#872)', () => {
  const syntax = 'options= needs exactly one ::option{value=row.field label=row.field} template without a bracket label';
  const select = (array: string, ...lines: string[]) => choice('select', `n options=${array}`, ...lines);
  it.each<Case>([
    [select('far', 'text'), 1, syntax],
    [select('far', '::option[L]{value=row.id label=row.name}'), 1, syntax],
    [select('far', '::option{value=1 label=row.name}'), 1, syntax],
    [select('far', '::option{value=row.id label=row.name x=1}'), 1, syntax],
    [select('far', TEXTS), 1, 'option value= must read a number field of row'],
    [select('far', '::option{value=row.id label=row.id}'), 1, 'option label= must read a string field of row'],
    [select('bad', TEMPLATE), 1, 'option 2 value: division by zero'],
    [select('names', TEMPLATE), 1, 'option 2 label: division by zero'],
    [select('funds', TEMPLATE), 1, 'option 3 needs a number value and a nonempty string label without NUL'],
    [select('twice', TEMPLATE), 1, 'select option values must be unique'],
    [select('far', TEMPLATE), 1, 'select option is outside the calc input range'],
    [choice('radio', 'd options=far', TEMPLATE), 1, 'radio option 99 is not in the calc domain of d, [1, 2]'],
    [choice('checkbox', 'ts options=far', TEXTS), 1, 'checkbox option "zz" is not in the calc domain of ts, ["a", "b"]'],
    [choice('radio', 'u options=far', TEXTS).replace('far', 'longer'), 0, 'options= must name a constant array of records'],
    [select('""', TEMPLATE), 0, 'options= must name a constant array of records'],
    [select('far'), 0, syntax],
    [select('far', TEMPLATE, TEMPLATE), 0, syntax],
    [select('far', TEMPLATE, 'text'), 0, syntax],
  ])('(%#)', (markdown, offset, message) => {
    check(markdown, offset, message);
    checkHidden(markdown);
  });

  it('a failed constraint is at the template too', () => {
    const calc = '```calc\nlong = [{ t: "a", name: "A" }, { t: "long", name: "B" }]\ninput s = "a" in string[1..2]\n```\n\n';
    const { messages } = renderActive(calc + choice('radio', 's options=long', TEXTS));
    expect(messages).toEqual([{ severity: 'error', line: 7, column: 1, message: expect.stringContaining('string length') }]);
  });

  it('the number of records and the limits of the document stay at the control', () => {
    const rows = (name: string, last: number, label: string) => `${name} = for i in range(0, ${last}) do { id: i, name: "${label}" }`;
    const calc = `\`\`\`calc\ninput n = 0 in 0..1000\nempty = for i in [1] if i == 0 then { id: i, name: "A" }\n${rows('most', 255, 'A')}\n${rows('many', 256, 'A')}\n${rows('long', 127, 'a'.repeat(2048))}\n\`\`\`\n\n`;
    const messages = (...arrays: string[]) => renderActive(calc + arrays.map(array => choice('radio', `n options=${array}`, TEMPLATE)).join('\n')).messages.map(m => [(m.line! - 9) / 4, m.message]);
    expect(messages('empty')).toEqual([[0, 'options= needs 1 to 256 records']]);
    expect(messages('most', 'many')).toEqual([[1, 'options= needs 1 to 256 records']]);
    expect(messages(...Array.from({ length: 9 }, () => 'most'))).toEqual([[8, 'too many generated options in this document (limit 2048)']]);
    expect(messages('long', 'long')).toEqual([[1, 'generated options exceed 256 KiB of text']]);
  });

  it('a value that no record offers stays at the control', () => {
    const calc = '```calc\nsome = [{ id: 1, name: "A" }]\ninput d = 1 in [1, 2]\nlive = [{ id: d, name: "A" }]\n```\n\n';
    const messages = (array: string, input = 'd') => renderActive(calc + choice('radio', `${input} options=${array}`, TEMPLATE)).messages.map(m => [m.line, m.message]);
    expect(messages('some')).toEqual([[7, 'radio offers no option for [2] in the calc domain of d; readers can\'t choose it here']]);
    expect(messages('live')).toEqual([[7, 'options= must be constant and cannot depend on inputs']]);
  });
});
