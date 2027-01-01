import { createSession, parse, parseFormat } from '@vchernoy/calc';
import type { Element } from 'hast';
import type { ContainerDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { createChartHelpers } from '../src/chart-helpers.js';
import { createProcessor } from '../src/index.js';
import { numberlineFigure } from '../src/numberline-figure.js';
import { failedMark, readMarks, type MarkContext, type NumberlineMark } from '../src/numberline-marks.js';
import { numberlineOptionProperties, readNumberlineOptions, type NumberlineOptions } from '../src/numberline-options.js';
import { labelSource } from '../src/plugin-helpers.js';

const program = parse([{ id: 'c', text: 'input n = 3 in 0..10' }]);
if (program.diagnostics.length) throw new Error('invalid fixture');

/** Reads the lines of a number line; `compiled` lists the values that were compiled, in order. */
function read(lines: string[], shown = true) {
  const file = new VFile(lines.join('\n'));
  const nodes = createProcessor().parse(file).children;
  const { liveAttribute } = createChartHelpers({ session: createSession(program), controlLabel: () => '', chartLabel: () => ({ text: '', name: '', key: '', content: [] }) });
  const compiled: string[] = [];
  const ctx: MarkContext = {
    controlLabel: node => labelSource(node, file),
    liveAttribute: (raw, what) => { compiled.push(what); return liveAttribute(raw, what); },
  };
  return { marks: readMarks(nodes, shown, ctx), nodes, compiled };
}
function marksOf(...lines: string[]): NumberlineMark[] {
  const { marks } = read(lines);
  if ('problem' in marks) throw new Error(marks.problem);
  return marks;
}
/** The message of a problem, with the line it belongs to. */
const problemOf = (lines: string[], shown?: boolean) => {
  const { marks } = read(lines, shown);
  return 'problem' in marks ? [marks.problem, marks.where?.position?.start.line] : undefined;
};

describe('the options of a number line', () => {
  const constant = (raw: string, field: string) => (raw === '' ? `${field} needs a number` : Number(raw));
  const options = (attrs: ContainerDirective['attributes']) => readNumberlineOptions(attrs!, { constantControlValue: constant, formatAttribute: raw => parseFormat(raw ?? undefined) });

  it('have the ends as ticks unless ticks= gives a step', () => {
    expect(options({ min: '0', max: ' 2 ' })).toEqual({ min: 0, max: 2, step: undefined, ticks: [0, 2], format: { kind: 'auto' } });
    expect(options({ min: '0', max: '2', ticks: '0.5', format: 'fixed:1' })).toEqual({ min: 0, max: 2, step: 0.5, ticks: [0, 0.5, 1, 1.5, 2], format: { kind: 'fixed', digits: 1 } });
  });

  it.each([
    [{ min: '', step: '1' }, 'numberline accepts only min, max, ticks and format'],
    [{ max: '1', ticks: '0' }, 'numberline needs min= and max='],
    [{ min: '', max: '' }, 'min needs a number'],
    [{ min: '1', max: '' }, 'max needs a number'],
    [{ min: '1', max: '1', ticks: '0' }, 'min must be less than max (got 1 and 1)'],
    [{ min: 'x', max: '1' }, 'min must be less than max (got NaN and 1)'],
    [{ min: '0', max: '1', ticks: '' }, 'ticks needs a number'],
    [{ min: '0', max: '1', ticks: '0', format: 'zz' }, 'ticks must be greater than 0'],
    [{ min: '0', max: '1000', ticks: '1', format: 'zz' }, 'ticks gives more than 50 ticks; use a larger step'],
    [{ min: '0', max: '1', format: 'zz' }, parseFormat('zz')],
  ])('give the first problem: %o', (attrs, message) => {
    expect(options(attrs)).toBe(message);
  });

  it('go to the runtime as they are', () => {
    const attrs = { min: '0', max: '2', ticks: '0.5', format: 'fixed:1' };
    expect(numberlineOptionProperties(attrs, options(attrs) as NumberlineOptions)).toEqual({
      className: ['active-chart', 'active-numberline'], dataActiveChart: 'numberline', dataActiveMin: '0', dataActiveMax: '2', dataActiveTicks: '0.5', dataActiveFormat: 'fixed:1',
    });
    expect(Object.keys(numberlineOptionProperties({ min: '0', max: '2' }, options({ min: '0', max: '2' }) as NumberlineOptions))).not.toContain('dataActiveTicks');
  });
});

describe('the marks of a number line', () => {
  it('are points with one value and ranges with two', () => {
    const marks = marksOf('::point[A]{value=" n "}', '::range[B]{to="n + 1" from=n color=2}');
    expect(marks).toMatchObject([
      { kind: 'point', name: 'point "A"', label: 'A', expressions: ['n'], results: [{ kind: 'value', value: 3 }], color: 1 },
      { kind: 'range', name: 'range "B"', label: 'B', expressions: ['n', 'n + 1'], results: [{ value: 3 }, { value: 4 }], color: 2 },
    ]);
    expect(marks[1]!.node.position!.start.line).toBe(2);
  });

  it('cycle the colors of points, counting those with a color= of their own; a range has color 8', () => {
    const point = '::point[A]{value=1}';
    const lines = [point, '::point[A]{value=1 color=5}', '::range[R]{from=0 to=1}', ...Array.from({ length: 6 }, () => point)];
    expect(marksOf(...lines).map(mark => mark.color)).toEqual([1, 5, 8, 3, 4, 5, 6, 7, 1]);
  });

  it.each<[lines: string[], message: string, line?: number]>([
    [[], 'numberline needs 1 to 24 points or ranges'],
    [Array.from({ length: 25 }, () => '::bar[A]'), 'numberline needs 1 to 24 points or ranges'],
    [['::bar[A]{value=1}'], 'numberline children must be ::point[label]{value=…} or ::range[label]{from=… to=…}', 1],
    [['::point[A]{value=1}\n\ntext'], 'numberline children must be ::point[label]{value=…} or ::range[label]{from=… to=…}', 3],
    [['::point[]{value=nope from=1 color=9}'], 'a point accepts only value and color', 1],
    [['::range[]{value=1}'], 'a range accepts only from, to and color', 1],
    [['::point[]{value=nope color=9}'], 'point color must be a whole number from 1 to 8', 1],
    [['::range[]{from=nope color=""}'], 'range color must be a whole number from 1 to 8', 1],
    [['::point[]{value=nope}'], 'each point needs a nonempty bracket label', 1],
    [['::point[A]'], 'point "A" value needs a calc expression', 1],
    [['::range[A]{from=nope}'], 'range "A" from: unknown name "nope"', 1],
    [['::range[A]{from=1}'], 'range "A" to needs a calc expression', 1],
    [['::point[A]{value=n}', '::point[B]{value=nope}', '::point[]{color=9}'], 'point "B" value: unknown name "nope"', 2],
  ])('give the first problem, at its line: %j', (lines, message, line) => {
    expect(problemOf(lines)).toEqual([message, line]);
  });

  it('are read no further than the first problem', () => {
    expect(read(['::point[A]{value=n}', '::range[B]{from=nope to=n}', '::point[C]{value=n}']).compiled).toEqual(['point "A" value', 'range "B" from']);
  });

  it('keep an invalid value in a hidden number line, but not an empty one', () => {
    expect(read(['::range[A]{from=nope to="1 / 0"}'], false).marks).toMatchObject([{ expressions: ['nope', '1 / 0'], results: [{ kind: 'value', value: 0 }, { kind: 'value', value: 0 }] }]);
    expect(problemOf(['::range[A]{from=nope to=" "}'], false)).toEqual(['range "A" to needs a calc expression', 1]);
  });

  it('fail at the first one without a finite value', () => {
    expect(failedMark(marksOf('::point[A]{value=n}'))).toBeUndefined();
    const marks = marksOf('::point[A]{value=n}', '::range[B]{from=n to="1 / (n - 3)"}', '::point[C]{value="ln(0)"}');
    expect(failedMark(marks)).toEqual({ mark: marks[1], message: 'division by zero' });
    const infinite: NumberlineMark = { ...marks[0]!, results: [{ kind: 'value', value: Infinity }] };
    expect(failedMark([infinite])).toEqual({ mark: infinite, message: 'a value must be a finite number' });
  });
});

describe('the figure of a number line', () => {
  const options: NumberlineOptions = { min: 0, max: 10, step: undefined, ticks: [0, 10], format: { kind: 'fixed', digits: 1 } };
  const figure = (marks: NumberlineMark[], shown = true) => numberlineFigure({
    title: 'T', caption: { type: 'text', value: 'caption' }, properties: { className: ['x'] }, options, marks, shown, failed: shown ? failedMark(marks) : undefined, locale: 'en-US',
  });
  const parts = (marks: NumberlineMark[], shown?: boolean) => {
    const { hName, hProperties, hChildren } = figure(marks, shown);
    const [caption, graphic, list] = hChildren as [unknown, Element, Element];
    expect([hName, hProperties, caption]).toEqual(['figure', { className: ['x'] }, { type: 'text', value: 'caption' }]);
    const rows = list.children as Element[];
    const share = (row: Element) => row.children[2] as Element;
    return { graphic, list, rows, texts: rows.map(row => (share(row).children[0] as { value: string }).value), errors: rows.map(row => (share(row).properties.className as string[]).includes('active-error')) };
  };
  const LINES = ['::point[A]{value=n}', '::range[B]{from=n to="n + 1"}'];

  it('has the drawing as JSON and a list of the marks with their values', () => {
    const { graphic, list, rows, texts, errors } = parts(marksOf(...LINES));
    const drawing = JSON.parse(graphic.properties.dataActiveSvg as string) as { shapes: { tag: string }[] };
    expect(drawing.shapes.some(shape => shape.tag === 'circle')).toBe(true);
    expect(list.properties).toMatchObject({ role: 'list', ariaLabel: 'Number line: T' });
    expect(rows.map(row => row.properties)).toEqual([
      { className: ['active-chart-item'], dataActiveColor: '1', dataActivePoint: 'n' },
      { className: ['active-chart-item'], dataActiveColor: '8', dataActiveFrom: 'n', dataActiveTo: 'n + 1' },
    ]);
    expect(rows.map(row => (row.children[0] as Element).properties.className)).toEqual([['active-chart-swatch', 'active-chart-c1'], ['active-chart-swatch', 'active-chart-c8', 'active-chart-swatch-range']]);
    expect(texts).toEqual(['3.0', '3.0 to 4.0']);
    expect(errors).toEqual([false, false]);
  });

  it('shows a failed mark instead of the drawing and of every value', () => {
    const { graphic, texts, errors } = parts(marksOf(...LINES, '::point[C]{value="1 / 0"}'));
    expect(graphic.properties).toEqual({ className: ['active-visual-graphic'] });
    expect(texts).toEqual(['', '', '⚠ division by zero']);
    expect(errors).toEqual([false, false, true]);
  });

  it('has neither a drawing nor values in a hidden branch', () => {
    const { marks } = read([...LINES, '::point[C]{value=nope}'], false);
    const { graphic, texts } = parts(marks as NumberlineMark[], false);
    expect(graphic.properties.dataActiveSvg).toBeUndefined();
    expect(texts).toEqual(['', '', '']);
  });
});
