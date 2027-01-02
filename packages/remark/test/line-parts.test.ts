import { parseFormat, type Result } from '@vchernoy/calc';
import type { Element, ElementContent } from 'hast';
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import { createProcessor } from '../src/index.js';
import { lineFigure, type LineView } from '../src/line-figure.js';
import { readLineOptions, type LineChartOptions } from '../src/line-options.js';
import { lineCellProblem, lineRowProblem } from '../src/line-problems.js';
import { lineTemplate, readSeriesList, type Series } from '../src/line-series.js';

const gen = { from: 'a', next: 'b', limit: 5, every: 1 };
const optionsContext = {
  generatorOf: (attrs: object) => ('from' in attrs ? gen : 'no rows'),
  formatAttribute: (raw: string | null | undefined) => (raw ? parseFormat(raw) : { kind: 'auto' as const }),
  constantControlValue: (raw: string, field: string) => (raw === 'zz' ? `${field} is unknown` : Number(raw)),
};
const options = (attrs: Record<string, string | null>) => readLineOptions({ from: 'a', ...attrs }, optionsContext);

/** The lines of a chart, the first of them on line 2, as the modules see them: a live label has the text "now" in place of its braces. */
function read(...lines: string[]) {
  const node = createProcessor().parse([':::line[T]', ...lines, ':::'].join('\n')).children[0] as ContainerDirective;
  const shows: string[] = [];
  const list = readSeriesList(node.children.slice(1), true, {
    chartLabel: line => {
      const name = line.children.map(child => ('value' in child ? child.value : '')).join('');
      const text = name.replace(/\{\{.*\}\}/, 'now');
      return { text, name, key: name.toLowerCase(), content: text ? [{ type: 'text', value: text }] : [] };
    },
    liveAttribute: (raw, what) => {
      shows.push(`${raw} (${what})`);
      return raw === 'zz' ? `${what}: unknown` : { evaluate: (): Result => ({ kind: 'value', value: 1 }) } as never;
    },
  });
  return { node, shows, list: list as Series[], problem: 'problem' in list ? [list.problem, list.where?.position?.start.line] : undefined };
}

describe('the options of a line chart', () => {
  it('are read with their defaults', () => {
    expect(options({})).toEqual({ gen, format: { kind: 'auto' }, xformat: { kind: 'auto' } });
    expect(options({ format: 'int', xformat: 'fixed:1', min: '-1', max: '5', x: ' row.year ', xlabel: ' Year ' }))
      .toEqual({ gen, format: { kind: 'int' }, xformat: { kind: 'fixed', digits: 1 }, min: -1, max: 5, x: 'row.year', xlabel: 'Year' });
  });

  it.each<[Record<string, string | null>, string]>([
    [{ foo: '1' }, 'line accepts only from, next, rows, until, limit, every, format, min, max, x, xformat and xlabel'],
    [{ xformat: 'nope' }, 'xformat: unknown format "nope"'],
    [{ min: 'zz' }, 'min is unknown'],
    [{ max: 'zz', min: 'zz' }, 'min is unknown'],
    [{ max: 'Infinity' }, 'max must be a finite number'],
    [{ min: '5', max: '5' }, 'min must be less than max'],
    [{ max: '0' }, 'max must be greater than 0'],
    [{ x: null }, 'x needs a calc expression over row'],
    [{ xlabel: ' ' }, 'xlabel needs text'],
  ])('%j: %s', (attrs, problem) => {
    expect(String(options(attrs)).slice(0, problem.length)).toBe(problem);
  });

  it('take a max of 0 or less with a min below it', () => {
    expect(options({ min: '-5', max: '0' })).toMatchObject({ min: -5, max: 0 });
  });

  it('name the problem of the rows before those of the chart', () => {
    expect(readLineOptions({ min: 'zz' }, optionsContext)).toBe('no rows');
  });
});

describe('the series of a line chart', () => {
  it('are read with the next color, and what messages call them', () => {
    const { list, shows } = read('::series[A {{k}}]{value=" row.a " show=on}', '::series[B]{value=row.b color=5}', '::series[C]{value=row.c}');
    expect(list.map(({ label, name, value, color, show, node }) => [label, name, value, color, show?.source, node.position!.start.line])).toEqual([
      ['A now', 'A {{k}}', 'row.a', 1, 'on', 2], ['B', 'B', 'row.b', 5, undefined, 3], ['C', 'C', 'row.c', 3, undefined, 4],
    ]);
    expect(shows).toEqual(['on (series "A {{k}}" show)']);
    expect(lineTemplate('row.x', list)).toEqual({ x: 'row.x', series: [
      { label: 'A now', value: 'row.a', color: 1, show: 'on' }, { label: 'B', value: 'row.b', color: 5 }, { label: 'C', value: 'row.c', color: 3 },
    ] });
    expect(lineTemplate(undefined, [])).toEqual({ series: [] });
  });

  const A = '::series[A]{value=1}', needs = 'each series needs value= with a calc expression over row, and optionally color= and show=';
  it.each<[string[], string, number | undefined]>([
    [[], 'line needs 1 to 8 ::series[Label]{value=expression} lines', undefined],
    [[A, '::col[B]{value=1}'], 'line children must be ::series[Label]{value=expression}', 3],
    [[A, '::series[B]'], needs, 3],
    [[A, '::series[B]{value=1 format=int}'], needs, 3],
    [['::series{value=1}'], 'each series needs a nonempty bracket label, e.g. ::series[Balance]{value=row.balance}', 2],
    [[A, '::series[a]{value=2}'], 'series "a" appears twice; the series of a line chart need different labels', 3],
    [[A, '::series[B]{value=1 show=zz}'], 'series "B" show: unknown', 3],
    [Array.from({ length: 9 }, (_, i) => `::series[S${i}]{value=1}`), 'a line chart has at most 8 series', 10],
  ])('%j: %s', (lines, problem, line) => {
    expect(read(...lines).problem).toEqual([problem, line]);
  });

  it('refuse a color that is none', () => {
    expect(read(A, '::series[B]{value=1 color=red}').problem).toEqual([expect.stringMatching(/^series color must be /), 3]);
  });
});

describe('the problems of a line chart', () => {
  const { list } = read('::series[A]{value=row.a}', '::series[B]{value=row.b show=1}');
  const at = (part: 'until' | number) => ({ part, diagnostic: { message: 'bad', severity: 'error' as const, span: {} as never } });

  it('belong to x or to a series, in the order of the cells', () => {
    expect(lineCellProblem({ problems: [at('until'), at(0)] }, { x: 'row.x' }, list)).toEqual({ problem: 'x: bad' });
    expect(lineCellProblem({ problems: [at(2), at(0)] }, { x: 'row.x' }, list)).toEqual({ problem: 'series "B": bad', where: list[1]!.node });
    expect(lineCellProblem({ problems: [at(0)] }, {}, list)).toEqual({ problem: 'series "A": bad', where: list[0]!.node });
    expect(lineCellProblem({ problems: [at('until')] }, {}, list)).toBeUndefined();
  });

  it('say which row they are in, but for show=', () => {
    const found = (kind: 'x' | 'value' | 'show', series: number) => lineRowProblem({ kind, series, row: 2, message: 'bad' }, list);
    expect(found('x', -1)).toEqual({ problem: 'x (row 3): bad' });
    expect(found('value', 1)).toEqual({ problem: 'series "B" (row 3): bad', where: list[1]!.node });
    expect(found('show', 0)).toEqual({ problem: 'series "A": show: bad', where: list[0]!.node });
  });
});

describe('the figure of a line chart', () => {
  const copies: string[] = [];
  const textOf = (node: ElementContent): string => (node.type === 'text' ? node.value : 'children' in node ? node.children.map(textOf).join(' ') : '');
  const draw = (more: Partial<LineView>, chart: Partial<LineChartOptions> = {}) => {
    const { node, list } = read('::series[A]{value=row.a show=on}', '::series[B]{value=row.b}');
    copies.length = 0;
    const figure = lineFigure({
      node, title: { text: 'T', name: 'T', key: 'T', content: [{ type: 'text', value: 'T' }] }, options: { ...options({}) as LineChartOptions, ...chart }, series: list, built: undefined, ...more,
    }, {
      rowProperties: () => ({ dataActiveRowLimit: '5' }), caption: () => ({ type: 'text', value: 'caption' }),
      toHast: piece => ({ type: 'text', value: typeof piece === 'string' ? piece : piece.children!.join('') }),
      repeatLabel: (content, where) => { copies.push(`${textOf(content[0]!)} at ${where.position!.start.line}`); return [...content]; },
    });
    const find = (name: string, inside: ElementContent[] = figure.hChildren): Element[] => inside.flatMap(el => (el.type !== 'element' ? [] : [...(el.tagName === name ? [el] : []), ...find(name, el.children)]));
    return { figure, find };
  };

  it('has an empty table with a header for each series while the chart is hidden', () => {
    const { figure, find } = draw({});
    expect(figure.hProperties).toEqual({ className: ['active-chart', 'active-line'], dataActiveChart: 'line', dataActiveRowLimit: '5' });
    expect(find('th').map(th => [th.properties, textOf(th)])).toEqual([[{ scope: 'col' }, 'Row'], [{ scope: 'col', dataActiveCell: 'row.a' }, 'A'], [{ scope: 'col', dataActiveCell: 'row.b' }, 'B']]);
    expect(find('li').map(li => li.properties.dataActiveShow)).toEqual(['on', undefined]);
    expect([find('tbody')[0]!.children, find('p')[0]!.properties.hidden]).toEqual([[], true]);
    // The labels stand on the page for the second time.
    expect(copies).toEqual(['T at 1', 'A at 2', 'B at 3']);
  });

  it('marks a hidden series in the legend and in the table, and shows what the rows gave', () => {
    const piece = (text: string) => ({ tag: 'span', children: [text] });
    const { figure, find } = draw({ built: { shown: [false, true], yLabels: [piece('10')], xLabels: [piece('1')], rows: [piece('row')], values: '[1]', status: 'cut', problems: [] } }, { min: 0, max: 9, x: 'row.x', xlabel: 'Year' });
    expect(figure.hProperties).toMatchObject({ dataActiveMin: '0', dataActiveMax: '9', dataActiveLineValues: '[1]' });
    expect([...find('li'), ...find('th')].map(el => el.properties.hidden)).toEqual([true, undefined, undefined, true, undefined]);
    expect(find('th')[0]).toMatchObject({ properties: { dataActiveCell: 'row.x' }, children: [{ value: 'Year' }] });
    expect(find('div').map(div => [div.properties.className, textOf(div)]).slice(1, 5)).toEqual([[['active-line-y'], '10'], [['active-line-graph'], ''], [['active-line-x'], '1'], [['active-line-xlabel'], 'Year']]);
    expect([textOf(find('tbody')[0]!), find('p')[0]!.properties.hidden, textOf(find('p')[0]!)]).toEqual(['row', false, 'cut']);
  });

  it('calls x "x" when it has an expression and no name', () => {
    expect(textOf(draw({}, { x: 'row.x' }).find('th')[0]!)).toBe('x');
  });
});
