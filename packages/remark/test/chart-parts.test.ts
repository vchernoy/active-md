import { createSession, parse } from '@vchernoy/calc';
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { barsOptionProperties, readBarsOptions, type BarsOptions } from '../src/bar-options.js';
import { createChartHelpers } from '../src/chart-helpers.js';
import { evaluateShow, readChartItem, readColor, readShow, readValue, type ChartItemContext } from '../src/chart-items.js';
import type { ChartLabelFn } from '../src/directive-context.js';
import { createProcessor, renderActive } from '../src/index.js';
import { drawPlainBars, readPlainBars } from '../src/plain-bars.js';
import { labelSource } from '../src/plugin-helpers.js';
import { createStackLegend } from '../src/stack-legend.js';
import { drawStackedBars } from '../src/stacked-bars-view.js';
import { readStackedBars, type BarLines } from '../src/stacked-bars.js';

const program = parse([{ id: 'c', text: 'input n = 3 in 0..10\ninput off = 0 in 0..1\nitems = [1, 2]' }]);
if (program.diagnostics.length) throw new Error('invalid fixture');

/** The ::lines of a source, and what the chart modules need to read them. A label's key ignores its case. */
function setup(...lines: string[]) {
  const file = new VFile(lines.join('\n'));
  const nodes = createProcessor().parse(file).children as LeafDirective[];
  const session = createSession(program);
  const labels: string[] = [];
  const chartLabel: ChartLabelFn = (node, _shown, copies = 1) => {
    const text = labelSource(node, file).trim();
    labels.push(`${text} x${copies}`);
    return { text, name: text, key: text.toLowerCase(), content: text ? [{ type: 'text', value: text }] : [] };
  };
  const reports: string[] = [];
  const { liveAttribute } = createChartHelpers({ session, controlLabel: () => '', chartLabel });
  const ctx: ChartItemContext & { file: VFile; locale: string } = {
    file, session, locale: 'en-US', showsMissing: { missing: true }, chartLabel, liveAttribute,
    at: node => node.position && { line: node.position.start.line, column: node.position.start.column },
    report: (d, place) => reports.push(`${place!.line}: ${d.message}`),
  };
  /** Every ::bar with the ::segment lines after it. */
  const groups = () => nodes.reduce<BarLines[]>((all, node) => { if (node.name === 'bar') all.push({ bar: node, segments: [] }); else all.at(-1)!.segments.push(node); return all; }, []);
  return { ctx, nodes, groups, labels, reports };
}
/** The message of a problem, with the line it belongs to. */
const problemOf = (result: object) => ('problem' in result ? [result.problem, (result as { where?: LeafDirective }).where?.position?.start.line] : undefined);
const OPTIONS: BarsOptions = { segmented: false, direction: 'right', stack: 'sum', labels: 'value', format: { kind: 'auto' }, max: undefined };

describe('the options of a slice, bar or segment', () => {
  it('reads a color', () => {
    expect([undefined, null, '3', '9', ''].map(raw => readColor(raw, 'series'))).toEqual([undefined, undefined, 3, 'series color must be a whole number from 1 to 8', 'series color must be a whole number from 1 to 8']);
  });

  it('keeps an invalid value in a hidden chart, for the runtime to report', () => {
    const { ctx } = setup();
    expect(readValue(' n * 2 ', 'bar "A"', true, ctx)).toMatchObject({ expression: 'n * 2' });
    expect(readValue('nope', 'bar "A"', true, ctx)).toBe('bar "A": unknown name "nope"');
    expect(readValue('nope', 'bar "A"', false, ctx)).toMatchObject({ expression: 'nope', compiled: { diagnostics: [{ message: 'unknown name "nope"' }] } });
  });

  it('keeps an invalid show= in a hidden chart too, but not an empty one', () => {
    const { ctx } = setup();
    for (const shown of [true, false]) {
      expect(readShow(undefined, 'bar "A"', shown, ctx)).toBeUndefined();
      expect([null, '', '  '].map(raw => readShow(raw, 'bar "A"', shown, ctx))).toEqual(Array(3).fill('bar "A" show needs a calc expression'));
      expect(readShow(' n > 1 ', 'bar "A"', shown, ctx)).toMatchObject({ source: 'n > 1' });
    }
    expect(readShow('nope', 'bar "A"', true, ctx)).toBe('bar "A" show: unknown name "nope"');
    expect(readShow('nope', 'bar "A"', false, ctx)).toMatchObject({ source: 'nope' });
  });

  it('hides an item only if show= is falsy, and reports an error at the line', () => {
    const { ctx, nodes, reports } = setup('::bar[A]', '::bar[B]');
    const evaluate = (source: string | undefined, shown = true) => {
      const show = readShow(source, 'bar "B"', false, ctx);
      if (typeof show === 'string') throw new Error(show);
      return evaluateShow(show, 'bar "B"', nodes[1]!, shown, ctx);
    };
    expect([undefined, 'n', 'off'].map(source => evaluate(source))).toEqual([{ hidden: false }, { hidden: false }, { hidden: true }]);
    expect(evaluate('1 / off', false)).toEqual({ hidden: false });
    expect(reports).toEqual([]);
    expect(evaluate('1 / off')).toEqual({ hidden: false, problem: 'show: division by zero' });
    expect(reports).toEqual(['2: bar "B": show: division by zero']);
  });

  it('reads a whole line, and gives its first problem', () => {
    const read = (line: string, shown = true) => {
      const { ctx, nodes } = setup('', line);
      return readChartItem(nodes[0]!, 'slice', shown, ctx);
    };
    expect(read('::slice[A]{value=n color=2 show=off}')).toMatchObject({ name: 'slice "A"', expression: 'n', color: 2, show: { source: 'off' }, content: [{ value: 'A' }] });
    expect(read('::slice[A]{value=1}')).toMatchObject({ color: undefined, show: undefined });
    const options = 'each slice needs value= with a calc expression, and optionally color= and show=';
    expect(['::slice[A]', '::slice[A]{value=" "}', '::slice[]{value=1 x=1 color=9}'].map(line => problemOf(read(line)))).toEqual(Array(3).fill([options, 2]));
    expect(problemOf(read('::slice[]{value=nope color=9 show=nope}'))).toEqual(['slice color must be a whole number from 1 to 8', 2]);
    expect(problemOf(read('::slice[]{value=nope show=nope}'))).toEqual(['each slice needs a nonempty bracket label', 2]);
    expect(problemOf(read('::slice[A]{value=nope show=nope}'))).toEqual(['slice "A": unknown name "nope"', 2]);
    expect(problemOf(read('::slice[A]{value=1 show=nope}'))).toEqual(['slice "A" show: unknown name "nope"', 2]);
    expect(problemOf(read('::slice[A]{value=nope show=nope}', false))).toBeUndefined();
  });
});

describe('the options of a bar chart', () => {
  const constant = (raw: string) => (raw === '' ? 'max needs a number' : Number(raw));
  const read = (attrs: ContainerDirective['attributes'], segmented = false) => readBarsOptions(attrs!, segmented, segmented ? 'the ::bar line' : 'each ::bar', constant);

  it('have defaults that depend on the kind of chart', () => {
    expect(read({})).toEqual(OPTIONS);
    expect(read({}, true)).toEqual({ ...OPTIONS, segmented: true, labels: 'total' });
    expect(read({ labels: 'none', format: 'int', max: ' 20 ', direction: 'up', stack: 'sum' }, true)).toEqual({ segmented: true, labels: 'none', format: { kind: 'int' }, max: 20, direction: 'up', stack: 'sum' });
  });

  it.each([
    [{ direction: 'left' }, false, 'unknown direction "left" (use right or up)'],
    [{ direction: '' }, false, 'unknown direction "" (use right or up)'],
    [{ stack: 'sum' }, false, 'stack needs stacked bars: ::segment lines after each ::bar'],
    [{ stack: 'avg' }, true, 'unknown stack "avg" (use sum or percent)'],
    [{ labels: 'total' }, false, 'labels=total needs stacked bars (::segment lines); a plain bar shows its value with labels=value'],
    [{ labels: 'x' }, false, 'unknown labels "x" (use value or none)'],
    [{ labels: 'x' }, true, 'unknown labels "x" (use total, value or none)'],
    [{ max: '5', stack: 'percent' }, true, 'max has no effect with stack=percent: every bar fills the scale'],
    [{ max: '' }, false, 'max needs a number'],
    [{ max: '0' }, false, 'max must be greater than 0'],
    [{ max: 'x' }, false, 'max must be greater than 0'],
    // Several errors: the order of the checks is fixed, and the order of the attributes doesn't matter.
    [{ max: '0', format: '?', labels: 'x', stack: 'avg', direction: 'left' }, true, 'unknown direction "left" (use right or up)'],
    [{ max: '0', format: '?', labels: 'x', stack: 'avg' }, true, 'unknown stack "avg" (use sum or percent)'],
    [{ max: '0', format: '?', labels: 'x' }, true, 'unknown labels "x" (use total, value or none)'],
  ])('%j gives a message (stacked: %s)', (attrs, segmented, message) => {
    expect(read(attrs, segmented)).toBe(message);
  });

  it('check the format before max, and name the one ::bar line of a generated chart', () => {
    expect(read({ max: '0', format: '?' })).toMatch(/format/);
    expect(readBarsOptions({ stack: 'sum' }, false, 'the ::bar line', constant)).toBe('stack needs stacked bars: ::segment lines after the ::bar line');
  });

  it('are on the figure only if the author gave them, except the kind and the direction', () => {
    expect(barsOptionProperties({}, OPTIONS)).toEqual({ className: ['active-chart', 'active-bars'], dataActiveChart: 'bars' });
    const attrs = { labels: 'none', format: 'int', max: '2e1', direction: 'up' };
    expect(barsOptionProperties(attrs, read(attrs, true) as BarsOptions)).toEqual({
      className: ['active-chart', 'active-bars', 'active-bars-stacked', 'active-bars-up'], dataActiveChart: 'bars',
      dataActiveBarLabels: 'none', dataActiveFormat: 'int', dataActiveBarMax: '20', dataActiveBarDirection: 'up',
    });
  });
});

describe('the legend of a stacked chart', () => {
  const legendOf = (...lines: string[]) => {
    const parts = setup(...lines);
    const bars = parts.groups().map(({ bar, segments }, b) => ({ name: `bar "${b + 1}"`, node: bar, segments }));
    return { ...parts, bars, legend: createStackLegend(bars.length, true, parts.ctx) };
  };

  it('takes the names from the first bar, and evaluates an equal label only once', () => {
    const { legend, bars: [a, b], labels } = legendOf('::bar[1]', '::segment[In]', '::segment[Out]', '::bar[2]', '::segment[In]', '::segment[OUT]');
    expect(a!.segments.map(segment => legend.add(a!, segment))).toEqual(['In', 'Out']);
    expect(b!.segments.map((segment, s) => legend.match(b!, segment, s))).toEqual(['In', 'OUT']);
    // The names of the first bar are repeated in the text of both bars. "In" has the same source in bar 2, "OUT" another one.
    expect(labels).toEqual(['In x3', 'Out x3', 'OUT x1']);
    expect(legend.segments()).toEqual([{ text: 'In', name: 'In', content: [{ type: 'text', value: 'In' }], color: 1 }, { text: 'Out', name: 'Out', content: [{ type: 'text', value: 'Out' }], color: 2 }]);
  });

  it('needs nonempty, different names', () => {
    const { legend, bars: [a, b] } = legendOf('::bar[1]', '::segment[In]', '::segment[in]', '::segment[]', '::bar[2]', '::segment[]');
    const results = a!.segments.map(segment => legend.add(a!, segment));
    expect(results.slice(1).map(result => problemOf(result as object))).toEqual([
      ['segment "in" appears twice in bar "1"; the segments of a bar need different labels', 3], ['each segment needs a nonempty bracket label', 4],
    ]);
    expect(problemOf(legend.match(b!, b!.segments[0]!, 0) as object)).toEqual(['each segment needs a nonempty bracket label', 6]);
  });

  it('points at the segment that differs, or at the bar with too few or too many', () => {
    const { legend, bars } = legendOf('::bar[1]', '::segment[In]', '::segment[Out]', '::bar[2]', '::segment[Out]', '::segment[In]', '::bar[3]', '::segment[In]', '::bar[4]', '::segment[In]', '::segment[Out]', '::segment[Tax]');
    bars[0]!.segments.forEach(segment => legend.add(bars[0]!, segment));
    const message = (bar: number) => `bar "${bar}" must have the same segments as bar "1", in the same order (In, Out), so the chart has one legend`;
    const match = (b: number, s: number) => problemOf(legend.match(bars[b]!, bars[b]!.segments[s]!, s) as object);
    expect(match(1, 0)).toEqual([message(2), 5]);
    expect(match(2, 0)).toEqual([message(3), 7]);
    expect(match(3, 0)).toEqual([message(4), 9]);
    expect(match(3, 2)).toEqual([message(4), 12]);
  });

  it('gives a segment one color, and names the last bar that set it', () => {
    const { legend, bars } = legendOf('::bar[1]', '::segment[In]', '::segment[Out]', '::bar[2]', '::segment[In]', '::segment[Out]', '::bar[3]', '::segment[In]', '::segment[Out]');
    bars[0]!.segments.forEach(segment => legend.add(bars[0]!, segment));
    expect([legend.setColor(1, 5, 'Out', bars[0]!), legend.setColor(1, 5, 'Out', bars[1]!)]).toEqual([undefined, undefined]);
    expect(problemOf(legend.setColor(1, 6, 'Out', bars[2]!)!)).toEqual(['segment "Out" has color 6 here but color 5 in bar "2"; a segment keeps one color, for one legend', 9]);
    expect(legend.segments().map(({ color }) => color)).toEqual([1, 5]);
  });
});

describe('plain bars', () => {
  const draw = (lines: string[], shown = true, options = OPTIONS) => {
    const { ctx, nodes, reports } = setup(...lines);
    const bars = readPlainBars(nodes, shown, ctx);
    if ('problem' in bars) throw new Error(bars.problem);
    return { ...drawPlainBars(bars, options, shown, ctx), reports };
  };

  it('stop at the first line with a problem', () => {
    const { ctx, nodes, labels } = setup('::bar[A]{value=1}', '::bar[B]{value=1 show=nope}', '::bar[C]');
    expect(problemOf(readPlainBars(nodes, true, ctx))).toEqual(['bar "B" show: unknown name "nope"', 2]);
    expect(labels).toEqual(['A x1', 'B x1']);
  });

  it('give the values for the picture, and say whether all of them are hidden', () => {
    expect(draw(['::bar[A]{value=n}', '::bar[B]{value=2}'])).toMatchObject({ properties: { dataActiveBarValues: '3,2' }, conditional: false, empty: false });
    expect(draw(['::bar[A]{value=n show=off}', '::bar[B]{value=2}'])).toMatchObject({ conditional: true, empty: false });
    expect(draw(['::bar[A]{value=n show=off}'])).toMatchObject({ conditional: true, empty: true });
    expect(draw(['::bar[A]{value="1 / off" show=off}'], false)).toMatchObject({ properties: {}, conditional: true, empty: false, reports: [] });
  });

  it('report the errors of show= first, then that of a value', () => {
    const { properties, rows, reports } = draw(['::bar[A]{value="1 / off"}', '::bar[B]{value=1 show="2 / off"}']);
    expect(reports).toEqual(['2: bar "B": show: division by zero', '1: bar "A": division by zero']);
    expect(properties).toEqual({});
    expect(rows.map(row => JSON.stringify(row).match(/"⚠ [^"]*"/g))).toEqual([['"⚠ division by zero"'], ['"⚠ show: division by zero"']]);
  });
});

describe('stacked bars', () => {
  const read = (lines: string[], shown = true) => {
    const { ctx, groups, labels } = setup(...lines);
    return { result: readStackedBars(groups(), shown, ctx), labels };
  };
  const draw = (lines: string[], shown = true, options: Partial<BarsOptions> = {}) => {
    const { ctx, groups, reports } = setup(...lines);
    const chart = readStackedBars(groups(), shown, ctx);
    if ('problem' in chart) throw new Error(chart.problem);
    return { ...drawStackedBars(chart, { ...OPTIONS, segmented: true, labels: 'total', ...options }, shown, ctx), reports };
  };
  const hidden = (nodes: unknown[]) => nodes.map(node => (node as { properties: { hidden?: boolean } }).properties.hidden === true);

  it.each<[string[], [string, number]]>([
    [['::bar[]{value=1}'], ['each bar needs a nonempty bracket label', 1]],
    [['::bar[A]{value=1}'], ['bar "A" has no ::segment lines; in a stacked chart every bar needs them', 1]],
    [['::bar[A]{value=1 color=1}', '::segment[S]'], ['bar "A" has value= and ::segment lines; give one or the other', 1]],
    [['::bar[A]{value=""}', '::segment[S]'], ['bar "A" has value= and ::segment lines; give one or the other', 1]],
    [['::bar[A]{color=1 show=nope}', '::segment[S]'], ['bar "A" has segments, so it takes only show=; values and colors go on its ::segment lines', 1]],
    [['::bar[A]{show=nope}', ...Array.from({ length: 10 }, (_, i) => `::segment[S${i}]`)], ['bar "A" has 10 segments; a bar has at most 8', 10]],
    [['::bar[A]{show=nope}', '::segment[]'], ['bar "A" show: unknown name "nope"', 1]],
    [['::bar[A]', '::segment[]{color=9}'], ['each segment needs value= with a calc expression, and optionally color= and show=', 2]],
    [['::bar[A]', '::segment[]{value=nope color=9}'], ['each segment needs a nonempty bracket label', 2]],
    [['::bar[A]', '::segment[S]{value=nope color=9}'], ['segment color must be a whole number from 1 to 8', 2]],
    [['::bar[A]', '::segment[S]{value=1 color=2}', '::bar[B]', '::segment[S]{value=nope color=3}'], ['segment "S" has color 3 here but color 2 in bar "A"; a segment keeps one color, for one legend', 4]],
    [['::bar[A]', '::segment[S]{value=nope show=nope}'], ['bar "A", segment "S": unknown name "nope"', 2]],
    [['::bar[A]', '::segment[S]{value=1 show=nope}'], ['bar "A", segment "S" show: unknown name "nope"', 2]],
  ])('%j has a problem at its line', (lines, problem) => {
    expect(problemOf(read(lines).result)).toEqual(problem);
  });

  it('are read in order, each with the segments of the legend', () => {
    const { result, labels } = read(['::bar[A]', '::segment[S]{value=n}', '::segment[T]{value=2 color=1}', '::bar[B]{show=off}', '::segment[S]{value=3}', '::segment[T]{value=4 show=n}']);
    expect(result).toMatchObject({
      bars: [{ name: 'bar "A"', show: undefined, segments: [{ expression: 'n' }, { expression: '2' }] }, { name: 'bar "B"', show: { source: 'off' }, segments: [{ expression: '3' }, { show: { source: 'n' } }] }],
      legend: [{ name: 'S', color: 1 }, { name: 'T', color: 1 }],
    });
    expect(labels).toEqual(['A x1', 'S x3', 'T x3', 'B x1']);
  });

  it('hide a swatch when no bar shows the segment, and a bar when none of its segments is shown', () => {
    // Bar A is hidden itself; bar B shows only T.
    const lines = ['::bar[A]{show=off}', '::segment[S]{value=1}', '::segment[T]{value=1}', '::bar[B]', '::segment[S]{value=1 show=off}', '::segment[T]{value=5}'];
    const some = draw(lines);
    expect(some).toMatchObject({ properties: { dataActiveBarStack: 'sum', dataActiveBarValues: '0,0;0,5' }, conditional: true, empty: false });
    expect([hidden(some.rows), hidden((some.key as { children: unknown[] }).children)]).toEqual([[true, false], [true, false]]);
    const none = draw([...lines.slice(0, 5), '::segment[T]{value=5 show=off}']);
    expect([none.empty, hidden(none.rows)]).toEqual([true, [true, true]]);
    const later = draw(lines, false);
    expect([later.empty, hidden(later.rows), later.properties]).toEqual([false, [false, false], { dataActiveBarStack: 'sum' }]);
  });

  it('report the errors of show= of all bars, then of all segments, then that of a value', () => {
    const { rows, reports } = draw(['::bar[A]', '::segment[S]{value=-1 show="1 / off"}', '::bar[B]{show="1 / off"}', '::segment[S]{value=1 show="1 / off"}'], true, { stack: 'percent' });
    expect(reports).toEqual(['3: bar "B": show: division by zero', '2: bar "A", segment "S": show: division by zero', '4: bar "B", segment "S": show: division by zero', '2: bar "A", segment "S": stack=percent needs values of 0 or more (got -1)']);
    expect(rows.map(row => JSON.stringify(row).match(/"⚠ [^"]*"/g))).toEqual([['"⚠ S: stack=percent needs values of 0 or more (got -1)"'], ['"⚠ show: division by zero"']]);
  });
});

describe('a child of plain bars or of a pie that is no item (#867)', () => {
  const calc = '```calc\ninput n = 3 in 0..10\n```\n\n';
  const note = (html: string) => /<span class="active-error" role="note">⚠ ([^<]*)<\/span>/.exec(html)?.[1];

  describe.each([['bars', 'bar'], ['pie', 'slice']])(':::%s', (chart, item) => {
    const message = `${chart} children must be ::${item}[label]{value=expression}`;

    it.each(['text', '- a list', `:${item}[B]{value=1}`, `::${item === 'bar' ? 'slice' : 'bar'}[B]{value=1}`, ':::note\ntext\n:::'])('is reported at its line, and the chart shows it in place of the picture: %s', line => {
      const { html, messages } = renderActive(`${calc}:::::${chart}[T]\n::${item}[A]{value=n}\n${line}\n::${item}[C]{value=nope}\n:::::\n`, { locale: 'en-US' });
      expect(messages.map(m => [m.line, m.column, m.message])).toEqual([[7, 1, message]]);
      expect(html).not.toContain('<figure');
      expect(note(html)).toBe(message);
    });

    it.each([[`::${item}[B]{value=nope}`, `${item} "B": unknown name "nope"`], ['text', message]])('is reported at the chart if it has no position, as one that a plugin made: %s', (line, problem) => {
      const file = new VFile(`${calc}:::${chart}[T]\n::${item}[A]{value=n}\n${line}\n:::\n`);
      const tree = createProcessor().parse(file);
      delete (tree.children[1] as ContainerDirective).children[2]!.position;
      createProcessor().runSync(tree, file);
      expect(file.messages.map(m => [m.line, m.message])).toEqual([[5, problem]]);
    });
  });

  it('is reported at its line in a chart with segments too; a wrong number of lines is a problem of the chart', () => {
    const lines = (md: string) => renderActive(calc + md).messages.map(m => [m.line, m.message]);
    expect(lines(':::bars[T]\n::bar[A]\n::segment[S]{value=n}\n\ntext\n:::\n')).toEqual([[9, 'bars children must be ::bar[label]{value=expression}']]);
    expect(lines(':::bars[T]\n:::\n')).toEqual([[5, 'bars needs 1 to 24 bars']]);
    expect(lines(':::pie[T]\n:::\n')).toEqual([[5, 'pie needs 1 to 24 slices']]);
  });
});
