// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { valueLines } from '../src/reader-text-values';
import { reading } from './reading-fixture';

function lines(html: string, results: Record<string, number | null> = {}, locale = 'en-US') {
  const { read } = reading(html, { results, locale });
  return valueLines(read, locale);
}

it('lists values, meters and grids as they are shown, with their labels', () => {
  expect(lines('<output data-active-value="a *\n 2">$ 2,000</output>'
    + '<div data-active-meter="score"><span class="active-meter-label">Score</span><span class="active-meter-value">7 of 9</span></div>'
    + '<figure data-active-chart="grid" data-active-grid="part"><figcaption>Chance</figcaption><span class="active-grid-text">25 of 100</span></figure>'
    + '<div data-active-meter="bare"><span class="active-meter-value">1</span></div>'))
    .toEqual(['a * 2 = $ 2,000', 'score = 7 of 9   (Score)', 'part = 25 of 100   (Chance)', 'bare = 1']);
});

it('lists the results in formulas: formatted as asked, else with at most 6 decimals', () => {
  const tex = (source: string) => `<span data-active-tex="${source}"></span>`;
  const results = { a: 1234.56789012, b: 2000000, none: null };
  expect(lines(tex('{{a}} + {{b}} = {{a | int}}') + tex('{{none}} {{none | int}} {{bad}} {{12}}') + tex('{{a | nonsense}}'), results)).toEqual([
    'a = 1234.56789', 'b = 2000000', 'a = 1,235', 'none = —', 'bad = ⚠ unknown bad', expect.stringMatching(/^a = ⚠ .*nonsense/)]);
  expect(lines(tex('{{b | int}}'), results, 'de-DE')).toEqual(['b = 2.000.000']);
});

it('says the same thing once, and only what is not said elsewhere', () => {
  expect(lines('<output data-active-value="a">1</output><output data-active-value="a">1</output><output data-active-value="a">1.0</output>'
    + '<label class="active-input"><output data-active-value="slider">3</output></label>'
    + '<figure data-active-chart="bars"><span data-active-tex="{{a}}"></span></figure>'
    + '<output data-active-value="">2</output><output data-active-value="empty"></output><div hidden><output data-active-value="b">4</output></div><span data-active-value="c">5</span>'))
    .toEqual(['a = 1', 'a = 1.0']);
});
