import { createSession, parse, parseFormat } from '@vchernoy/calc';
import type { Element, ElementContent } from 'hast';
import type { ContainerDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import type { GeneratedTable } from '../src/generated-table.js';
import { createProcessor } from '../src/index.js';
import { readColumns, type Column } from '../src/table-columns.js';
import { tableFigure, type TableView } from '../src/table-figure.js';
import { readTableOptions, type TableOptions } from '../src/table-options.js';
import { rowCells } from '../src/table-cells.js';
import { columnProblem, shownProblems } from '../src/table-problems.js';

const gen = { from: 'a', next: 'b', limit: 5, every: 1 };
const formatAttribute = (raw: string | null | undefined) => (raw ? parseFormat(raw) : { kind: 'auto' as const });
const options = (attrs: Record<string, string | null>) => readTableOptions({ from: 'a', ...attrs }, { formatAttribute, generatorOf: attrs => ('next' in attrs ? 'no rows' : gen) });

/** The lines of a table, the first of them on line 2. */
function read(...lines: string[]) {
  const node = createProcessor().parse([':::table[T]', ...lines, ':::'].join('\n')).children[0] as ContainerDirective;
  const columns = readColumns(node.children.slice(1), { kind: 'int' }, {
    controlLabel: line => line.children.map(child => ('value' in child ? child.value : '')).join(''), formatAttribute,
  });
  return { columns: columns as Column[], problem: 'problem' in columns ? [columns.problem, columns.where?.position?.start.line] : undefined };
}

describe('the options of a table', () => {
  it('are read with their defaults', () => {
    expect(options({})).toEqual({ gen, format: { kind: 'auto' }, hiddenCaption: false });
    expect(options({ format: 'int', caption: 'hidden', sortBy: ' row.a ' })).toEqual({ gen, format: { kind: 'int' }, hiddenCaption: true, sort: { by: 'row.a', order: 'asc' } });
    expect(options({ sortBy: 'row.a', order: 'desc' })).toMatchObject({ sort: { by: 'row.a', order: 'desc' } });
  });

  it.each<[Record<string, string | null>, string]>([
    [{ foo: '1' }, 'table accepts only from, next, rows, until, limit, every, format, sortBy, order and caption'],
    [{ caption: null }, 'unknown caption ""'],
    [{ caption: 'no' }, 'unknown caption "no"'],
    [{ sortBy: ' ' }, 'table sortBy needs a numeric key expression'],
    [{ order: 'desc' }, 'table order needs sortBy'],
    [{ sortBy: 'row.a', order: 'up' }, 'table order must be asc or desc'],
    [{ next: 'b', format: 'nope' }, 'no rows'],
    [{ format: 'nope' }, 'unknown format "nope"'],
  ])('%j: %s', (attrs, problem) => {
    expect(String(options(attrs)).slice(0, problem.length)).toBe(problem);
  });
});

describe('the columns of a table', () => {
  it('are read with the format of the table, or their own', () => {
    const { columns } = read('::col[ A ]{value=" row.a "}', '::col[B]{value=row.b format=fixed:1 prefix=$ suffix="" good=" row.b > 1 " bad=row.c}', '::col[C]{value=row.c format=""}');
    expect(columns.map(({ node, ...column }) => [node.position!.start.line, column])).toEqual([
      [2, { header: 'A', expression: 'row.a', format: { kind: 'int' } }],
      [3, { header: 'B', expression: 'row.b', format: { kind: 'fixed', digits: 1 }, spec: 'fixed:1', units: { prefix: '$' }, tone: { good: 'row.b > 1', bad: 'row.c' } }],
      [4, { header: 'C', expression: 'row.c', format: { kind: 'auto' }, spec: '' }],
    ]);
  });

  const A = '::col[A]{value=1}', needs = 'each column needs value= with a calc expression over row, and optionally format=, prefix=, suffix=, good= and bad=';
  it.each<[string[], string, number | undefined]>([
    [[], 'table needs 1 to 12 columns', undefined],
    [Array.from({ length: 13 }, () => A), 'table needs 1 to 12 columns', undefined],
    [[A, '::series[B]{value=1}'], 'table children must be ::col[Header]{value=expression}', 3],
    [[A, '::col[B]{value=" "}'], needs, 3],
    [[A, '::col[B]{value=1 color=2}'], needs, 3],
    [['::col{value=1}'], 'each column needs a nonempty bracket header, e.g. ::col[Year]{value=row.year}', 2],
    [[A, '::col[B]{value=1 prefix=12345678901234567}'], 'column "B": prefix can have at most 16 characters', 3],
    [[A, '::col[B]{value=1 suffix=12345678901234567}'], 'column "B": suffix can have at most 16 characters', 3],
    [[A, '::col[B]{value=1 bad=" "}'], 'column "B": bad needs a calc expression over row', 3],
  ])('%j: %s', (lines, problem, line) => {
    expect(read(...lines).problem).toEqual([problem, line]);
  });

  it('refuse a format that is none', () => {
    expect(read(A, '::col[B]{value=1 format=nope}').problem).toEqual([expect.stringMatching(/^column "B": unknown format "nope"/), 3]);
  });
});

describe('the problems of a table', () => {
  /** The columns and their compiled rows: in the first `t` is a string, in the second `v` is 0. */
  const compile = (lines: string[], sortBy?: string) => {
    const { columns } = read(...lines), spec = rowCells(columns, sortBy);
    const rows = createSession(parse([{ id: 'c', text: 'ys = [{ v: 1, t: "a" }, { v: 0, t: "b" }]' }])).compileRows({ rows: 'ys', ...spec });
    const first = columnProblem(rows, columns);
    return { columns, rows, spec, first: first && [first.problem, first.where?.position?.start.line] };
  };
  const shown = (lines: string[], errors: GeneratedTable['errors'], sortBy?: string) => {
    const { rows, columns } = compile(lines, sortBy);
    return shownProblems(rows, columns, errors).map(({ problem, where }) => [problem, where?.position?.start.line]);
  };

  it('are looked for in the values, then the conditions, then the sort key', () => {
    expect(compile(['::col[A]{value=row.v bad=row.v}', '::col[B]{value=row.t good=1 bad=0}'], 'row.v + 1').spec)
      .toEqual({ cells: ['row.v', 'row.t', 'row.v', '0', '1', 'row.v + 1'], displayColumns: 2, missing: 2 });
    expect(compile(['::col[A]{value=row.v}']).spec).toEqual({ cells: ['row.v'], displayColumns: 1, missing: 1 });
  });

  it.each<[string[], string | undefined, [string, number | undefined] | undefined]>([
    [['::col[A]{value=row.v}', '::col[B]{value=x}'], 'y', ['column "B": unknown name "x"', 3]],
    [['::col[A]{value=row.v good=x}'], 'y', ['sortBy: unknown name "y"', undefined]],
    [['::col[A]{value=row.v good=x}', '::col[B]{value=row.t}'], undefined, undefined],
    [['::col[A]{value=row.v format=int}', '::col[B]{value=row.t format=int prefix=a}'], undefined, ['column "B": format requires a number', 3]],
    [['::col[B]{value=row.t format="" prefix=a}'], undefined, ['column "B": format requires a number', 2]],
    [['::col[B]{value=row.t prefix=a suffix=b}'], undefined, ['column "B": prefix requires a number', 2]],
    [['::col[B]{value=row.t suffix=b}'], undefined, ['column "B": suffix requires a number', 2]],
  ])('%j sorted by %s: %j', (lines, sortBy, problem) => {
    expect(compile(lines, sortBy).first).toEqual(problem);
  });

  it('name the row of a wrong value, condition or key', () => {
    const lines = ['::col[A]{value=row.v}', '::col[B]{value=row.v good=row.v}'];
    expect(shown(lines, [{ column: 1, row: 1, message: 'bad' }, { column: 1, tone: 'good', row: 0, message: 'bad' }, { column: 2, row: 4, message: 'bad' }], 'row.v'))
      .toEqual([['column "B" (row 2): bad', 3], ['column "B" good (row 1): bad', 3], ['sortBy (row 5): bad', undefined]]);
  });

  it('report a condition that does not compile once, before the rows, and not the other one of its column', () => {
    const error = (column: number, tone?: 'good' | 'bad') => ({ column, row: 0, message: 'bad', ...(tone ? { tone } : {}) });
    expect(shown(['::col[A]{value=row.v good=row.v bad=x}', '::col[B]{value=row.v bad=row.v}'], [error(0, 'bad'), error(0, 'good'), error(0), error(1, 'bad')]))
      .toEqual([['column "A" bad: unknown name "x"', 2], ['column "A" good (row 1): bad', 2], ['column "A" (row 1): bad', 2], ['column "B" bad (row 1): bad', 3]]);
  });
});

describe('the figure of a table', () => {
  const draw = (more: Partial<TableView>, table: Partial<TableOptions> = {}) => {
    const { columns } = read('::col[A]{value=row.a}', '::col[B]{value=row.b format=int prefix=$ suffix=%  good=1 bad=0}');
    const figure = tableFigure({ title: 'T', spec: undefined, options: { ...options({}) as TableOptions, ...table }, columns, built: undefined, ...more }, {
      rowProperties: () => ({ dataActiveRowLimit: '5' }), toHast: piece => ({ type: 'text', value: typeof piece === 'string' ? piece : piece.children!.join('') }),
    });
    const find = (name: string, inside: ElementContent[] = figure.hChildren): Element[] => inside.flatMap(el => (el.type !== 'element' ? [] : [...(el.tagName === name ? [el] : []), ...find(name, el.children)]));
    return { figure, find };
  };

  it('has the headers with their expressions, and no rows in a hidden table', () => {
    const { figure, find } = draw({});
    expect(figure.hProperties).toEqual({ className: ['active-table'], dataActiveChart: 'table', dataActiveRowLimit: '5' });
    expect(find('th').map(th => [th.properties, th.children])).toEqual([
      [{ scope: 'col', dataActiveCell: 'row.a' }, [{ type: 'text', value: 'A' }]],
      [{ scope: 'col', dataActiveCell: 'row.b', dataActiveFormat: 'int', dataActiveCellPrefix: '$', dataActiveCellSuffix: '%', dataActiveCellGood: '1', dataActiveCellBad: '0' }, [{ type: 'text', value: 'B' }]],
    ]);
    expect(find('div')[0]!.properties).toEqual({ className: ['active-table-scroll'], role: 'region', tabIndex: 0, ariaLabel: 'T' });
    expect(find('caption')[0]).toMatchObject({ properties: { className: ['active-chart-title'] }, children: [{ value: 'T' }] });
    expect([find('tbody')[0]!.children, find('p')[0]!.properties.hidden]).toEqual([[], true]);
  });

  it('carries the order, the format and a hidden caption, and shows what the rows gave', () => {
    const built = { rows: [{ tag: 'tr', children: ['row'] }], status: 'cut', errors: [] } as unknown as GeneratedTable;
    const { figure, find } = draw({ built, spec: null }, { hiddenCaption: true, sort: { by: 'row.a', order: 'desc' } });
    expect(figure.hProperties).toMatchObject({ dataActiveSortBy: 'row.a', dataActiveOrder: 'desc', dataActiveFormat: '' });
    expect(find('caption')[0]!.properties.className).toEqual(['active-chart-title', 'active-visually-hidden']);
    expect(find('tbody')[0]!.children).toEqual([{ type: 'text', value: 'row' }]);
    expect(find('p')[0]).toMatchObject({ properties: { hidden: false }, children: [{ value: 'cut' }] });
  });
});
