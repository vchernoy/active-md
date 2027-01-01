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
