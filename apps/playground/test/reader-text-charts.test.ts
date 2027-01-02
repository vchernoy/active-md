// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { chartBlocks, MAX_COPIED_ROWS } from '../src/reader-text-charts';
import { reading } from './reading-fixture';

function blocks(html: string, results: Record<string, number | null> = {}) {
  const { read, evaluated } = reading(html, { results });
  return { texts: chartBlocks(read, 'en-US'), evaluated };
}
const table = (kind: string, rows: number, rest = '') => `<figure data-active-chart="${kind}"><table><caption>Costs</caption><thead><tr><th>Name</th><th hidden>Gone</th><th>n</th></tr></thead><tbody>`
  + Array.from({ length: rows }, (_, i) => `<tr><td>a|b\\</td><td hidden>x</td><td>${i}</td></tr>`).join('') + `</tbody></table>${rest}</figure>`;

it('writes a table, and the numbers of a line chart, as Markdown', () => {
  expect(blocks(table('table', 2) + table('line', 1)).texts).toEqual([
    'Table: Costs\n| Name | n |\n|---|---|\n| a\\|b\\\\ | 0 |\n| a\\|b\\\\ | 1 |',
    'Chart: Costs\n| Name | n |\n|---|---|\n| a\\|b\\\\ | 0 |']);
});

it('has no column names without rows, but says why there are none', () => {
  expect(blocks(table('table', 0, '<p class="active-chart-status">No rows.</p><p class="active-chart-status"></p>')).texts).toEqual(['Table: Costs\nNo rows.']);
});

it('copies 20 rows and counts the rest', () => {
  expect(MAX_COPIED_ROWS).toBe(20);
  const last = (rows: number) => blocks(table('table', rows, '<p class="active-chart-status">Note.</p>')).texts[0]!.split('\n').slice(-2);
  expect(last(20)).toEqual(['| a\\|b\\\\ | 19 |', 'Note.']);
  expect(last(21)).toEqual(['… 1 more row', 'Note.']);
  expect(last(50)).toEqual(['… 30 more rows', 'Note.']);
  const bars = `<figure data-active-chart="bars"><ul class="active-bars-list">${'<li><span class="active-chart-label">A</span></li>'.repeat(22)}</ul></figure>`;
  expect(blocks(bars).texts[0]!.split('\n').at(-1)).toBe('… 2 more items');
});

const item = (label: string, share = '', rest = '') => `<li ${rest}><span class="active-chart-label">${label}</span><span class="active-chart-share">${share}</span></li>`;
it('lists the parts of pies, number lines and bars', () => {
  expect(blocks(`<figure data-active-chart="pie"><figcaption>Split</figcaption><ul class="active-chart-legend">${item('One', '60%')}${item('Two', '', 'hidden')}</ul></figure>`
    + `<figure data-active-chart="numberline"><ul class="active-chart-legend">${item('Mark', '5')}</ul></figure>`
    + `<figure data-active-chart="bars"><ul class="active-bars-list">${item('Now', '7')}${item('Bare')}<li><span class="active-chart-label">Stack</span>: <span class="active-bar-parts">In 1, Out 2</span></li></ul></figure>`).texts)
    .toEqual(['Chart: Split\nOne: 60%', 'Chart: \nMark: 5', 'Chart: \nNow: 7\nBare\nStack: In 1, Out 2']);
});

it('gives the numbers of a pie that shows none, unless the pie failed', () => {
  const pie = (rest = '') => `<figure data-active-chart="pie" data-active-pie-labels="none"><ul class="active-chart-legend">${item('A', '', 'data-active-slice="a"')}${item('B', '', 'data-active-slice="b"')}${item('C', '', 'data-active-slice="c"')}</ul>${rest}</figure>`;
  expect(blocks(pie(), { a: 1234.5, b: null })).toEqual({ texts: ['Chart: \nA: 1,234.5\nB: —\nC: ⚠ unknown c'], evaluated: ['a', 'b', 'c'] });
  expect(blocks(pie('<p class="active-error">⚠</p>'), { a: 1 })).toEqual({ texts: ['Chart: \nA\nB\nC'], evaluated: [] });
});

it('lists the steps of a flowchart and the texts of a shape, and leaves a grid to the values', () => {
  expect(blocks('<figure data-active-chart="flow"><figcaption>Steps</figcaption><ol class="active-flow-steps"><li>Start → End</li><li>End</li></ol></figure>'
    + '<figure data-active-chart="shape"><span class="active-shape-text">3 m</span></figure><figure data-active-chart="grid"></figure><div hidden><figure data-active-chart="shape"></figure></div>').texts)
    .toEqual(['Flowchart: Steps\nStart → End\nEnd', 'Chart: \n3 m']);
});
