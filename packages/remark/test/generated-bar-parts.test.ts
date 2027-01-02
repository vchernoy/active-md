import { createSession, parse } from '@vchernoy/calc';
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { generatedBarsFigure, type GeneratedBarsView } from '../src/generated-bar-figure.js';
import { readRowLabel } from '../src/generated-bar-label.js';
import { partOfCell, partOfProblem } from '../src/generated-bar-places.js';
import { readBarsTemplate, templateLines } from '../src/generated-bar-template.js';
import { barsCells, generatedBars, type BarsTemplate } from '../src/generator.js';
import { createProcessor, renderActive } from '../src/index.js';
import { labelSource } from '../src/plugin-helpers.js';

/** A generated chart with these lines, and what the modules need to read it. The chart's line is 1, so the first of `lines` is on line 2. */
function setup(...lines: string[]) {
  const file = new VFile([':::bars[Costs]', ...lines, ':::'].join('\n'));
  const node = createProcessor().parse(file).children[0] as ContainerDirective;
  const names: string[] = [];
  const ctx = {
    file, limits: { labelExpressions: 0 },
    controlLabel: (line: LeafDirective, _value: undefined, copies: number) => {
      const text = labelSource(line, file);
      names.push(`${text} x${copies}`);
      return text;
    },
  };
  return { node, ctx, names };
}
/** The template of such a chart, or its problem with the line it belongs to. */
function read(...lines: string[]) {
  const { node, ctx, names } = setup(...lines);
  const found = templateLines(node);
  const result = 'problem' in found ? found : readBarsTemplate(found, 10, ctx);
  return { found, names, result: 'problem' in result ? [result.problem, result.where?.position?.start.line] : result };
}
const labelOf = (label: string, count = 0) => {
  const { node, ctx } = setup(`::bar[${label}]`);
  ctx.limits.labelExpressions = count;
  return { label: readRowLabel(node.children[1] as LeafDirective, ctx), count: ctx.limits.labelExpressions };
};
const YEAR = '::bar[Year {{row.year}}]';

describe('the lines of a generated chart', () => {
  it('finds the ::bar line and the ::segment lines after it', () => {
    const lines = templateLines(setup(YEAR, '::segment[A]{value=1}', '::segment[B]{value=2}').node);
    expect('bar' in lines && [lines.bar.name, lines.segments.map(line => line.position!.start.line)]).toEqual(['bar', [3, 4]]);
  });

  it.each([
    [[], 'a generated bars chart starts with one ::bar[Label {{row.…}}] line: the template of every bar', undefined],
    [['::segment[A]{value=1}', YEAR], 'a generated bars chart starts with one ::bar[Label {{row.…}}] line: the template of every bar', 2],
    [['Text.', '', YEAR], 'a generated bars chart starts with one ::bar[Label {{row.…}}] line: the template of every bar', 2],
    [[YEAR, '::segment[A]{value=1}', YEAR], 'a generated bars chart has one ::bar line, the template of every bar; its rows come from from= and next=, or rows=', 4],
    [[YEAR, '::slice[A]{value=1}'], 'a generated bars chart has one ::bar line, optionally followed by ::segment lines', 3],
  ])('names the line that does not belong there: %j', (lines, problem, line) => {
    expect(read(...lines).result).toEqual([problem, line]);
  });
});

describe('the label of a generated row', () => {
  it('reads texts and placeholders, with the format as written', () => {
    expect(labelOf('Year {{ row.year }}: {{row.left | fixed:1}}')).toEqual({ label: ['Year ', { expression: 'row.year' }, ': ', { expression: 'row.left', format: 'fixed:1' }], count: 2 });
    expect(labelOf(' Year ')).toEqual({ label: ['Year'], count: 0 });
  });

  it.each([
    ['a {{row.year', 'unclosed {{ in the bar label'],
    ['{{ { y = 2; y }', 'unclosed {{ in the bar label'],
    ['{{ }}', 'malformed {{…}} in the bar label'],
    ['{{a | int | int}}', 'in {{a | int | int}}: use one | format separator'],
    ['', 'the ::bar line needs a nonempty bracket label, e.g. ::bar[Year {{row.year}}]'],
  ])('refuses %j', (label, problem) => {
    expect(labelOf(label).label).toBe(problem);
  });

  it('takes 4 placeholders, and 256 in a document', () => {
    expect(labelOf('{{1}}'.repeat(4)).label).toHaveLength(4);
    expect(labelOf('{{1}}'.repeat(5))).toEqual({ label: 'a bar label can have at most 4 {{…}} placeholders', count: 4 });
    expect(labelOf('{{1}}', 255)).toEqual({ label: [{ expression: '1' }], count: 256 });
    expect(labelOf('{{1}}', 256).label).toBe('document exceeds 256 label expressions');
  });
});

describe('the template of a generated chart', () => {
  it('reads a plain bar', () => {
    expect(read('::bar[Y]{value=" row.left "}').result).toEqual({ label: ['Y'], value: 'row.left', color: 1 });
    expect(read('::bar[Y]{value=1 color=4 show=" row.on "}').result).toEqual({ label: ['Y'], show: 'row.on', value: '1', color: 4 });
  });

  it('reads segments; one without color= takes the color of its place', () => {
    expect(read('::bar[Y]{show=on}', '::segment[A]{value=" a "}', '::segment[B]{value=b color=7 show=" c "}', '::segment[C]{value=c}').result).toEqual({
      label: ['Y'], show: 'on', segments: [{ label: 'A', value: 'a', color: 1 }, { label: 'B', value: 'b', color: 7, show: 'c' }, { label: 'C', value: 'c', color: 3 }],
    });
  });

  it('counts the name of a segment for every row and for the legend', () => {
    expect(read(YEAR, '::segment[A]{value=1}', '::segment[B]{value=1}').names).toEqual(['A x11', 'B x11']);
  });

  const plain = 'the ::bar line needs value= with a calc expression over row, and optionally color= and show=';
  const segment = 'each segment needs value= with a calc expression over row, and optionally color= and show=';
  it.each([
    [['::bar[]{show=""}'], 'the ::bar line needs a nonempty bracket label, e.g. ::bar[Year {{row.year}}]', 2],
    [['::bar[Y]{show=" "}'], "the bar's show needs a calc expression", 2],
    [['::bar[Y]{value=1 show}', '::segment[A]{value=1}'], "the bar's show needs a calc expression", 2],
    [['::bar[Y]'], plain, 2],
    [['::bar[Y]{value=" "}'], plain, 2],
    [['::bar[Y]{value=1 labels=none}'], plain, 2],
    [['::bar[Y]{value=1 color=9}'], 'bar color must be a whole number from 1 to 8', 2],
    [['::bar[Y]{value=1 color=2}', '::segment[A]{value=1}'], 'the ::bar line has value= and ::segment lines; give one or the other', 2],
    [['::bar[Y]{color=2}', '::segment[A]{value=1}'], 'the ::bar line has segments, so it takes only show=; values and colors go on its ::segment lines', 2],
    [[YEAR, ...Array.from({ length: 9 }, () => '::segment[A]')], 'a bar has at most 8 segments', 11],
    [[YEAR, '::segment[A]{value=1}', '::segment[]'], segment, 4],
    [[YEAR, '::segment[A]{value=1 max=1}'], segment, 3],
    [[YEAR, '::segment[ ]{value=1 color=9}'], 'each segment needs a nonempty bracket label', 3],
    [[YEAR, '::segment[A]{value=1}', '::segment[ A ]{value=1 color=9}'], 'segment "A" appears twice; the segments of a bar need different labels', 4],
    [[YEAR, '::segment[A]{value=1 color=9 show=""}'], 'segment color must be a whole number from 1 to 8', 3],
    [[YEAR, '::segment[A]{value=1 show=""}'], 'segment "A" show needs a calc expression', 3],
  ])('names the first problem and its line: %j', (lines, problem, line) => {
    expect(read(...lines).result).toEqual([problem, line]);
  });
});

describe('the line of a problem in a generated chart', () => {
  const places = (...source: string[]) => {
    const { found, result } = read(...source);
    if ('problem' in found || Array.isArray(result)) throw new Error('invalid fixture');
    const show = ({ what, where }: { what: string; where: LeafDirective }) => `${what} on line ${where.position!.start.line}`;
    return {
      cells: barsCells(result).map((expression, i) => `${expression}: ${show(partOfCell(result, found, i))}`),
      problem: (where: 'value' | 'show' | 'label', segment: number) => show(partOfProblem(result, found, { row: 0, label: '', message: '', where, segment })),
    };
  };

  it('finds the line of every expression', () => {
    expect(places('::bar[{{a}} and {{b}}]{value=c show=d}').cells).toEqual(['a: label on line 2', 'b: label on line 2', 'c: value on line 2', 'd: show on line 2']);
    expect(places('::bar[{{a}}]', '::segment[A]{value=b}', '::segment[B]{value=c show=e}', '::segment[C]{value=d show=f}').cells)
      .toEqual(['a: label on line 2', 'b: segment "A" on line 3', 'c: segment "B" on line 4', 'd: segment "C" on line 5', 'e: show on line 4', 'f: show on line 5']);
    expect(places('::bar[Y]{show=b}', '::segment[A]{value=a show=c}').cells).toEqual(['a: segment "A" on line 3', 'b: show on line 2', 'c: show on line 3']);
  });

  it('finds the line of a problem in a row', () => {
    const plain = places('::bar[Y]{value=a show=b}'), stacked = places('::bar[Y]{show=b}', '::segment[A]{value=a}', '::segment[B]{value=a show=c}');
    expect([plain.problem('label', -1), plain.problem('value', -1), plain.problem('show', -1)]).toEqual(['label on line 2', 'bar on line 2', 'bar show on line 2']);
    expect([stacked.problem('label', -1), stacked.problem('show', -1), stacked.problem('value', 0), stacked.problem('show', 1)])
      .toEqual(['label on line 2', 'bar show on line 2', 'segment "A" on line 3', 'segment "B" show on line 4']);
  });
});

describe('the figure of a generated chart', () => {
  const session = createSession(parse([{ id: 'c', text: 'ys = [{ v: 1 }, { v: 2 }]' }]));
  const view = (template: BarsTemplate, shown = true): GeneratedBarsView => {
    const rows = session.compileRows({ rows: 'ys', cells: barsCells(template) });
    return {
      title: 'Costs', caption: { type: 'text', value: 'caption' }, options: { className: ['active-bars'] }, rows: { dataActiveRowRows: 'ys' }, template, stack: 'sum',
      built: shown ? generatedBars(template, rows.evaluate(10, 1), { stack: 'sum', labels: 'none', format: { kind: 'auto' }, locale: 'en-US', max: undefined, limit: 10, hasUntil: false }) : undefined,
    };
  };
  const figure = (template: BarsTemplate, shown?: boolean) => generatedBarsFigure(view(template, shown), piece => ({ type: 'text', value: typeof piece === 'string' ? piece : piece.tag }));
  const segments = [{ label: 'A', value: 'row.v', color: 2 }, { label: 'B', value: 'row.v', color: 5, show: '0' }];

  it('carries a plain template and the values', () => {
    const { hProperties, hChildren } = figure({ label: ['Y'], value: 'row.v', color: 3, show: 'row.v' });
    expect(hProperties).toEqual({ className: ['active-bars'], dataActiveBar: 'row.v', dataActiveBarColor: '3', dataActiveRowRows: 'ys', dataActiveRowLabel: '["Y"]', dataActiveRowShow: 'row.v', dataActiveBarValues: '1,2' });
    expect(hChildren).toMatchObject([{ value: 'caption' }, { tagName: 'ul', properties: { ariaLabel: 'Bar chart: Costs' }, children: [{ value: 'li' }, { value: 'li' }] }, { tagName: 'p', properties: { hidden: true }, children: [{ value: '' }] }]);
  });

  it('carries the segments in the legend, and hides one that no bar shows', () => {
    const { hProperties, hChildren } = figure({ label: ['Y'], segments });
    expect(hProperties).toMatchObject({ dataActiveBarStack: 'sum', dataActiveBarValues: '1,0;2,0' });
    expect(hProperties).not.toHaveProperty('dataActiveBar');
    expect(hChildren[2]).toMatchObject({ properties: { ariaHidden: 'true' }, children: [
      { properties: { className: ['active-chart-item'], dataActiveColor: '2', dataActiveSegment: 'row.v' } },
      { properties: { className: ['active-chart-item'], dataActiveColor: '5', dataActiveSegment: 'row.v', dataActiveShow: '0', hidden: true } },
    ] });
  });

  it('hides the list and says so when no row is shown', () => {
    const { hChildren } = figure({ label: ['Y'], value: 'row.v', color: 1, show: '0' });
    expect(hChildren[1]).toMatchObject({ properties: { hidden: true } });
    expect(hChildren.at(-1)).toMatchObject({ properties: { hidden: false }, children: [{ value: 'Nothing to show.' }] });
  });

  it('has the template but no rows in a hidden chart, where every segment stays in the legend', () => {
    const { hProperties, hChildren } = figure({ label: ['Y'], segments }, false);
    expect(hProperties).not.toHaveProperty('dataActiveBarValues');
    expect(hChildren[1]).toMatchObject({ children: [] });
    expect(hChildren[1]).not.toHaveProperty('properties.hidden');
    expect(hChildren[2]).not.toHaveProperty('children.1.properties.hidden');
  });
});

describe('the messages of a generated chart', () => {
  const messages = (...lines: string[]) => renderActive(['```calc', 'ys = [{ v: 1, t: "a" }, { v: 2, t: "b" }]', '```', ...lines].join('\n')).messages.map(({ line, message }) => `${line}: ${message}`);

  it('name first the chain, then a value or show=, then the label, then a format for a string', () => {
    expect(messages(':::bars[C]{rows=no limit=5}', '::bar[{{a}}]{value=b}', ':::')).toEqual(['4: bars "C": rows: unknown name "no"']);
    expect(messages(':::bars[C]{rows=ys limit=5}', '::bar[{{a}}]{value=row.v}', ':::')).toEqual(['5: bars "C", label: unknown name "a"']);
    expect(messages(':::bars[C]{rows=ys limit=5}', '::bar[{{a}}]{value=row.v show=b}', ':::')).toEqual(['5: bars "C", show: unknown name "b"']);
    expect(messages(':::bars[C]{rows=ys limit=5}', '::bar[{{row.t | int}}]{value=row.v show=b}', ':::')).toEqual(['5: bars "C", show: unknown name "b"']);
    expect(messages(':::bars[C]{rows=ys limit=5}', '::bar[{{row.v | int}} {{row.t | int}}]{value=row.v}', ':::')).toEqual(['5: bars "C", label: format requires a number']);
  });

  it('name the row of a wrong value', () => {
    expect(messages(':::bars[C]{rows=ys limit=5}', '::bar[Y]', '::segment[A]{value="1 / (row.v - 2)"}', ':::')).toEqual(['6: bars "C", segment "A" (row 2): division by zero']);
  });

  it('count what a chart can show, also in a hidden part of the page, where only the limit is reported', () => {
    const chart = (title: string) => [`:::bars[${title}]{rows=xs limit=200 every=2}`, '::bar[Y]', ...Array.from({ length: 8 }, (_, i) => `::segment[S${i}]{value=row}`), ':::'];
    const hidden = (title: string) => ['::::when[z]', ...chart(title), '::::'];
    const limit = (...charts: string[][]) => messages('```calc', 'input z = 0', 'xs = range(1, 200)', '```', ...charts.flat());
    // 101 rows of 8 segments in each chart, and 2,000 in a document.
    const message = 'document exceeds 2000 bars and segments in total (this generated chart can show 808)';
    expect(limit(hidden('{{1 / z}}'), chart('B'))).toEqual([]);
    expect(limit(hidden('{{1 / z}}'), chart('B'), chart('C'))).toEqual([`32: ${message}`]);
    expect(limit(chart('A'), chart('B'), hidden('C'))).toEqual([`31: ${message}`]);
  });

  it('warn about a row of the document, which the chart hides', () => {
    expect(messages('```calc', 'row = 1', '```', ':::bars[C]{rows=ys limit=5}', '::bar[Y]{value=row.v}', ':::')).toEqual([expect.stringMatching(/^7: the document defines "row", but inside this chart's next, until and values row is the current row/)]);
  });
});
