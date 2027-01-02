import { createSession, parse, type RowsEnd, type RowsSpec } from '@vchernoy/calc';
import type { ContainerDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import { rowsSpec, type Generator } from '../src/generated-rows.js';
import { readGenerator, rowProperties } from '../src/generator-attributes.js';
import { chainProblem, endProblem, lengthProblem } from '../src/generator-problems.js';
import { fromPiece } from '../src/hast-nodes.js';
import { createShownRows } from '../src/shown-rows.js';

/** What :::table, :::bars and :::line share when they generate their rows. */

const steps: Generator = { from: 'a', next: 'b', limit: 5, every: 1 };
const list: Generator = { rows: 'r', limit: 5, every: 1 };

describe('the attributes of a generator', () => {
  const asked: string[] = [];
  const constant = (raw: string, field: string) => { asked.push(`${field}=${raw}`); return raw === 'k' ? `${field} is not constant` : Number(raw); };
  const read = (attrs: Record<string, string | null>) => { asked.length = 0; return readGenerator(attrs, 'table', constant); };

  it('are read without spaces, and every is 1 when left out', () => {
    expect(read({ from: ' a ', next: ' b ', limit: ' 5 ' })).toStrictEqual(steps);
    expect(asked).toEqual(['limit=5']);
    expect(read({ rows: ' r ', limit: '200' })).toStrictEqual({ ...list, limit: 200 });
    expect(read({ from: 'a', rows: 'r', until: ' row > 1 ', limit: '5', every: '5' })).toStrictEqual({ from: 'a', rows: 'r', until: 'row > 1', limit: 5, every: 5 });
  });

  it.each<[Record<string, string | null>, string]>([
    [{}, 'a generated table needs from= (the first row) and next='],
    [{ from: 'a', next: ' ', until: '' }, 'a generated table needs from= (the first row) and next='],
    [{ next: 'b' }, 'a generated table needs from= (the first row) and next='],
    [{ rows: null, next: 'b' }, 'rows needs a calc expression that gives an array of rows'],
    [{ rows: 'r', next: '', from: '' }, 'a generated table takes next= or rows=, not both'],
    [{ rows: 'r', from: ' ' }, 'from needs a calc expression, the row before the rows'],
    [{ rows: 'r', until: ' ' }, 'until needs a calc expression over row'],
    [{ rows: 'r', until: '' }, 'until needs a calc expression over row'],
    [{ rows: 'r', until: null }, 'until needs a calc expression over row'],
    [{ rows: 'r' }, 'a generated table needs limit=, the most rows it may make (a whole number from 1 to 200)'],
    [{ rows: 'r', limit: 'k', every: '0' }, 'limit is not constant'],
    [{ rows: 'r', limit: null }, 'limit must be a whole number from 1 to 200'],
    [{ rows: 'r', limit: '1.5' }, 'limit must be a whole number from 1 to 200'],
    [{ rows: 'r', limit: '201' }, 'limit must be a whole number from 1 to 200'],
    [{ rows: 'r', limit: '5', every: 'k' }, 'every is not constant'],
    [{ rows: 'r', limit: '5', every: '0' }, 'every must be a whole number from 1 to limit'],
    [{ rows: 'r', limit: '5', every: '6' }, 'every must be a whole number from 1 to limit'],
  ])('%j: %s', (attrs, problem) => {
    expect(String(read(attrs)).slice(0, problem.length)).toBe(problem);
  });

  it('go to the page as they are, and every only when it is not 1', () => {
    expect(rowProperties(steps)).toStrictEqual({ dataActiveRowFrom: 'a', dataActiveRowNext: 'b', dataActiveRowLimit: '5' });
    expect(rowProperties({ ...list, until: 'u', every: 2 })).toStrictEqual({ dataActiveRowRows: 'r', dataActiveRowUntil: 'u', dataActiveRowLimit: '5', dataActiveRowEvery: '2' });
  });

  it('go to Calc without undefined keys', () => {
    expect(rowsSpec(steps, ['x'])).toStrictEqual({ from: 'a', next: 'b', cells: ['x'] });
    expect(rowsSpec({ ...list, until: 'u' }, [])).toStrictEqual({ rows: 'r', until: 'u', cells: [] });
  });
});

describe('the problems of a generator', () => {
  const compile = (spec: RowsSpec) => createSession(parse([{ id: 'c', text: 'k = 1' }])).compileRows(spec);

  it('before the rows are those of its own expressions, not of the cells', () => {
    expect(chainProblem(compile({ from: '1', next: 'zz', cells: ['yy'] }))).toBe('next: unknown name "zz"');
    expect(chainProblem(compile({ from: '1', next: '2', cells: ['yy'] }))).toBeUndefined();
  });

  it('say what stopped the rows, and in which row', () => {
    const error = (part: 'from' | 'next') => ({ kind: 'error', part, row: 2, message: 'bad' }) as const;
    const message = (end: RowsEnd, gen = steps) => { const problem = endProblem(end, gen); return problem && `${problem.severity}: ${problem.message}`; };
    expect([message(error('from')), message(error('next'))]).toEqual(['error: from: bad', 'error: next (row 3): bad']);
    expect(message({ kind: 'max' }, { ...steps, until: 'u' })).toBe('warning: until was not reached within limit=5 rows; the rows stop there');
    expect([message({ kind: 'max' }), message({ kind: 'done' }), message({ kind: 'until' }, { ...steps, until: 'u' })]).toEqual([undefined, undefined, undefined]);
  });

  it('say when rows= is always empty or can be cut', () => {
    const message = (max: number | undefined, more: object = {}) => lengthProblem(max === undefined ? undefined : { max }, { ...list, ...more })?.message;
    expect([message(undefined), message(5), message(4, { from: 'a' }), message(9, { until: 'u' })]).toEqual([undefined, undefined, undefined, undefined]);
    expect([message(0), message(0, { from: 'a', until: 'u' })]).toEqual(['rows is always an empty array, so nothing is shown', 'rows is always an empty array, so only the from row is shown']);
    expect(message(6)).toBe('rows can have up to 6 elements, more than limit=5 shows; the rows past the limit are cut without a note (raise limit to 6, or add until=)');
    expect(message(5, { from: 'a' })).toBe('rows can have up to 5 elements after from, more than limit=5 shows; the rows past the limit are cut without a note (raise limit to 6, or add until=)');
    expect([message(200), message(200, { from: 'a' })]).toEqual([expect.stringContaining('(raise limit to 200, or'), expect.stringContaining('(limit can be at most 200: shorten rows, or')]);
  });
});

describe('the rows that a block shows', () => {
  const node = { type: 'containerDirective', position: { start: { line: 3, column: 1 } } } as ContainerDirective;
  function setup(names: string[], visible = true) {
    const reports: string[] = [];
    const shown = createShownRows({
      program: { names: new Map(names.map(name => [name, {}])) as never }, isVisible: () => visible,
      report: ({ severity, message }, place) => { reports.push(`${place?.line} ${severity}: ${message}`); }, at: where => where.position?.start,
    });
    return { ...shown, reports };
  }
  const rows = createSession(parse([{ id: 'c', text: 'ys = [1, 2, 3]' }])).compileRows({ rows: 'ys', cells: ['row * 2'] });

  it('are evaluated within limit and every, with the name of the block in each message', () => {
    const { showRows, reports } = setup([]);
    expect(showRows(node, 'table "T"', rows, { ...list, every: 2 })).toMatchObject({ shown: [0, 2], cells: [[{ value: 2 }], [{ value: 6 }]] });
    expect(reports).toEqual([]);
    expect(showRows(node, 'table "T"', rows, { ...list, limit: 2 })).toMatchObject({ count: 2 });
    expect(reports).toEqual([expect.stringMatching(/^3 warning: table "T": rows can have up to 3 elements, more than limit=2 shows/)]);
  });

  it('are none in a hidden branch, and nothing is said there', () => {
    const { showRows, warnRowShadow, reports } = setup(['row'], false);
    warnRowShadow(node, 'table');
    expect([showRows(node, 'table "T"', rows, { ...list, limit: 2 }), reports]).toEqual([undefined, []]);
  });

  it('warn about a name of the document that they hide', () => {
    const { warnRowShadow, reports } = setup(['row']);
    warnRowShadow(node, 'chart');
    expect(reports).toEqual([expect.stringMatching(/^3 warning: the document defines "row", but inside this chart's next, until and values row is the current row/)]);
    const other = setup(['rows']);
    other.warnRowShadow(node, 'chart');
    expect(other.reports).toEqual([]);
  });
});

it('makes the markup of a neutral piece, with what is inside', () => {
  expect(fromPiece({ tag: 'li', props: { className: ['a'], hidden: true }, children: ['x', { tag: 'b' }] })).toEqual({
    type: 'element', tagName: 'li', properties: { className: ['a'], hidden: true }, children: [{ type: 'text', value: 'x' }, { type: 'element', tagName: 'b', properties: {}, children: [] }],
  });
});
