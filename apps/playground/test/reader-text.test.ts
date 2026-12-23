// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InputValue } from '@vchernoy/calc';
import { mount, type Mounted } from '@vchernoy/active-runtime';
import { renderActive } from '@vchernoy/remark-active';
import { MAX_COPIED_ROWS, readerText } from '../src/reader-text';
import { loan, loanText } from './loan-fixture';

let page: Mounted | undefined;
beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });
afterEach(() => { page?.destroy(); page = undefined; vi.unstubAllGlobals(); });

function copied(markdown: string, set: Record<string, InputValue> = {}): string | undefined {
  const { html, quiz } = renderActive(markdown, { locale: 'en-US', output: 'htmlAndMathml', quizManifest: true });
  document.body.innerHTML = html;
  page = mount(document.body, { locale: 'en-US', ...(quiz ? { quiz } : {}) });
  for (const [name, value] of Object.entries(set)) expect(page.session.set(name, value)).toBeUndefined();
  return readerText(document.body, page, { locale: 'en-US' });
}
const calc = (code: string, body: string) => `~~~calc\n${code}\n~~~\n\n${body}`;

it('copies the loan example as the issue describes', () => {
  expect(copied(loan, { years: 20 })).toBe(loanText);
});

it('names choices, units and exact values, and gives the default only for changed inputs', () => {
  const text = copied(calc([
    'input price = 1234.5678', 'input plan = 1 in [1, 2]', 'input city = "Haifa"', 'input fees = 0 in 0..1', 'input extras = [3]', 'input base = {rate: 5, name: "a"}', 'input unused = 7', 'input note = "x"',
  ].join('\n'), [
    '::edit[Price]{input=price prefix="$" suffix="a month"}', ':::radio[Plan]{input=plan}\n::option[Basic]{value=1}\n::option[Premium]{value=2}\n:::',
    '::edit[City]{input=city}', ':checkbox[Include fees]{input=fees}', ':::checkbox[Extras]{input=extras}\n::option[Gift wrap]{value=3}\n::option[Insurance]{value=6}\n:::',
  ].join('\n\n')), { plan: 2, city: 'Jaffa', note: 'one\n\nValues\nfake = 1', fees: 1, extras: [6, 3] });
  expect(text).toBe(`ActiveMD document

Inputs
price = 1234.5678   (Price, $ a month)
plan = 2   (Plan: Premium; default 1)
fees = 1   (Include fees: on; default 0)
unused = 7
city = "Jaffa"   (City; default "Haifa")
note = "one\\n\\nValues\\nfake = 1"   (default "x")
extras = [3, 6]   (Extras: Gift wrap, Insurance; default [3])
base = {rate: 5, name: "a"}
`);
});

it('leaves out what a condition hides, and never says yes or no for an unchecked one', () => {
  const body = ':::::when[a > 5]\nBig :value[a * 10]\n\n::::when[a > 1]\nInner :value[a * 100]\n::::\n\n::::when[a > 0]\nAlso\n::::\n:::::\n\n:::when[1 / (a - 2) > 0]\nx\n:::\n\n:::when[a > 1]\nSmall :value[a + 1]\n:::';
  const small = copied(calc('input a = 2\nsecret = a * 3', body))!;
  expect(small).toContain('Values\na + 1 = 3\n\n');
  // a > 1 is unchecked in the hidden part, but checked below it.
  expect(small).toContain('a > 5: no\na > 1: yes\na > 0: not checked, it is inside a hidden part\n1 / (a - 2) > 0: ⚠ ');
  expect(small).not.toContain('secret');
  page!.destroy();
  expect(copied(calc('input a = 2', body), { a: 6 })).toContain('Values\na * 10 = 60\na * 100 = 600\na + 1 = 7\n\nConditions\na > 5: yes\na > 1: yes\na > 0: yes\n1 / (a - 2) > 0: yes\n');
});

it('caps long tables and charts, and keeps cells in their columns', () => {
  const text = copied(calc('input n = 60 in 1..100\nrows = for i in range(1, n) do {i: i, t: "a | b"}', [
    ':::table[Many]{rows=rows limit=100}\n::col[Row]{value=row.i}\n::col[Text]{value=row.t}\n:::',
    ':::line[Trend]{rows=rows limit=100}\n::series[Up]{value=row.i}\n:::',
  ].join('\n\n')))!;
  const [, table = '', chart = ''] = text.split(/\n\n(?=Table|Chart)/);
  expect(table.split('\n').slice(0, 4)).toEqual(['Table: Many', '| Row | Text |', '|---|---|', '| 1 | a \\| b |']);
  for (const block of [table, chart]) {
    expect(block.split('\n').filter(line => /^\| \d/.test(line))).toHaveLength(MAX_COPIED_ROWS);
    expect(block.trimEnd().split('\n').at(-1)).toBe('… 40 more rows');
  }
});

it('copies formulas, meters, grids, stacked bars, hidden bars and flowcharts as the page shows them', () => {
  const text = copied(calc('input a = 1234.5\nquarter = 25 + a * 0', [
    'Total $x = {{a}} + {{a * 2 | int}}$ and :value[a]{format=int}.', '::meter[Score]{value=a max=2000 format=int}', '::grid[Chance]{total=100 filled=quarter}',
    ':::pie[Split]{labels=none}\n::slice[One]{value=a}\n::slice[Two]{value=1}\n:::',
    ':::bars[Stack]\n::bar[Now]\n::segment[In]{value=a}\n::segment[Out]{value=1}\n:::',
    ':::bars[Some]\n::bar[Seen]{value=a}\n::bar[Gone]{value=1 show="a < 0"}\n:::',
    ':::flow[Steps]\n::node[Start {{a}}]{id=one active="a > 0"}\n::node[End]{id=two active="a < 0"}\n::edge[go]{from=one to=two}\n:::',
  ].join('\n\n')))!;
  expect(text).toContain('Values\na = 1234.5\na * 2 = 2,469\na = 1,235\na = 1,235   (Score)\nquarter = 25 of 100   (Chance)\n\n');
  expect(text).toContain('Chart: Split\nOne: 1,234.5\nTwo: 1');
  expect(text).toContain('Chart: Stack\nNow: In 1,234.5, Out 1; total 1,235.5');
  expect(text).toContain('Chart: Some\nSeen: 1,234.5');
  expect(text).not.toContain('Gone');
  expect(text).toContain('Flowchart: Steps\nStart 1,234.5 (current) → go: End\nEnd\n');
});

it('leaves quizzes out and says so', () => {
  const text = copied(calc('input price = 80\npay = price / 2', ':value[pay]\n\n## Quiz\n\n:::question{type=number}\nWhat is half of :value[price + 1]?\n\n:answer[pay]\n:::\n\n::quiz-submit[Check]'))!;
  expect(text).toContain('pay = 40');
  expect(text).not.toContain('price + 1');
  expect(text).toContain('quiz. Its questions, its answers and any input without');
});

it('does not give a quiz answer away through its inputs', () => {
  const text = copied(calc('input work = 1\ninput key = 42\ninput seen = 3', ':edit[Seen]{input=seen}\n\n:::question{type=number}\n:slider[Guess]{input=work min=0 max=50}\n\n:answer[key]\n:::\n\n::quiz-submit[Check]'), { work: 41 })!;
  expect(text).toContain('Inputs\nseen = 3   (Seen)\n\nThe document');
  expect(text).not.toMatch(/work|key|4[12]/);
});

it('takes the label and units from any control of an input', () => {
  const text = copied(calc('input years = 30 in 5..40\ninput p = 9 in 0..99', ':slider{input=years} :edit[Term, years]{input=years} :slider[Price]{input=p} :edit[Price]{input=p prefix="$" suffix="a month"}'));
  expect(text).toContain('years = 30   (Term, years)\np = 9   (Price, $ a month)\n');
});

it('keeps odd text intact: backslashes in cells, a value equal to its name, generated headings, a failed pie, deep nesting', () => {
  const deep = Array.from({ length: 9 }, (_, i) => `${':'.repeat(12 - i)}when[a > ${i - 9}]`).join('\n') + '\nx\n' + Array.from({ length: 9 }, (_, i) => ':'.repeat(4 + i)).join('\n');
  const text = copied(calc('input a = 0\nbest = "best"\nrows = [{t: "C:\\\\|D", n: 7}]', [
    'Text[^1] :value[best]', ':::table[Paths]{rows=rows limit=5}\n::col[T]{value=row.t}\n::col[N]{value=row.n}\n:::',
    ':::pie[Split]\n::slice[X]{value=1/a}\n::slice[Y]{value=1234567}\n:::', deep, '[^1]: Note',
  ].join('\n\n')))!;
  expect(text).toMatch(/^ActiveMD document\n/);
  expect(text).toContain('best = best\n');
  expect(text).toContain('| C:\\\\\\|D | 7 |');
  expect(text).not.toContain('1,234,567');
  expect(text).toContain('a > -2: yes\na > -1: not checked, it is nested too deeply\n');
});

it('has nothing to copy for a document without inputs or live values', () => {
  expect(copied('# Notes\n\nJust text.')).toBeUndefined();
});

it('copies a missing number as the dash the page shows (#547)', () => {
  const body = 'Mean :value[avg]{suffix=" km"}, $m = {{avg | fixed:1}}, k = {{avg}}$\n\n:::when[isNone(avg)]\nNone\n:::\n\n'
    + ':::pie[P]{labels=none}\n::slice[A]{value=avg}\n::slice[B]{value=2}\n:::\n\n:::bars[B]\n::bar[A {{avg}}]{value=avg}\n:::\n\n:::line[L]{rows=rows limit=3}\n::series[S]{value=row}\n:::';
  const doc = calc('input n = 0 in 0..3\navg = if n == 0 then none else mean(range(1, n))\nrows = for i in range(1, 3) do if i <= n then i else none', body);
  const none = copied(doc)!;
  expect(none).toContain('\nValues\navg = —\n\nConditions\nisNone(avg): yes\n');
  expect(none).toContain('Chart: P\nA: —\nB: 2\n');
  expect(none).toContain('Chart: B\nA —: —\n');
  expect(none).toContain('| 0 | — |\n| 1 | — |\n| 2 | — |\nNothing to show: no series has a value.');
  expect(none).not.toMatch(/⚠|NaN|undefined/);
  page!.destroy();
  const three = copied(doc, { n: 3 })!;
  expect(three).toContain('\nValues\navg = 2 km\navg = 2.0\navg = 2\n\nConditions\nisNone(avg): no\n');
  expect(three).toContain('Chart: P\nA: 2\nB: 2\n');
});
