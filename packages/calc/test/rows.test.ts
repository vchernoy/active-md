import { describe, expect, it } from 'vitest';
import { createSession, parse, pickRows, type Result } from '../src/index.js';

/** Generated rows (#365): from / next / until, compiled once and evaluated as one bounded chain. */

const SAVINGS = `input years = 5 in 0..40
input rate = 5 in -100..100
fn step(r) {
  earned = r.balance * rate / 100
  r with { year: r.year + 1, balance: r.balance + earned + 100, paid: r.paid + 100 }
}
y0 = { year: 0, balance: 1000, paid: 1000 }`;

const session = (text = SAVINGS, limits?: Parameters<typeof createSession>[1]) => createSession(parse([{ id: 'c', text }], limits), limits);
const values = (cells: Result[][]) => cells.map(row => row.map(r => (r.kind === 'value' ? r.value : `⚠ ${r.message}`)));

describe('until, limit and every', () => {
  it('includes the row for which until holds: until="row.year >= years" gives years 0..years', () => {
    const s = session();
    const rows = s.compileRows({ from: 'y0', next: 'step(row)', until: 'row.year >= years', cells: ['row.year'] });
    expect(rows.problems).toEqual([]);
    const r = rows.evaluate(40);
    expect(r.count).toBe(6);
    expect(values(r.cells)).toEqual([[0], [1], [2], [3], [4], [5]]);
    expect(r.end).toEqual({ kind: 'until' });
    // The row count follows the inputs.
    s.set('years', 0);
    expect(rows.evaluate(40).count).toBe(1);
    s.set('years', 12);
    expect(rows.evaluate(40).count).toBe(13);
  });

  it('stops at the limit when until never holds, and says so', () => {
    const s = session();
    s.set('years', 40);
    const r = s.compileRows({ from: 'y0', next: 'step(row)', until: 'row.year >= years', cells: ['row.year'] }).evaluate(10);
    expect(r.count).toBe(10);
    expect(r.end).toEqual({ kind: 'max' });
    // The limit itself: exactly `limit` rows, even when until holds for the last one.
    expect(session().compileRows({ from: 'y0', next: 'step(row)', until: 'row.year >= 4', cells: [] }).evaluate(5)).toMatchObject({ count: 5, end: { kind: 'until' } });
  });

  it('makes exactly limit rows without until', () => {
    const r = session().compileRows({ from: 'y0', next: 'step(row)', cells: ['row.year'] }).evaluate(3);
    expect(r).toMatchObject({ count: 3, shown: [0, 1, 2], end: { kind: 'max' } });
  });

  it('shows every Nth row and always the last one', () => {
    expect(pickRows(0, 5)).toEqual([]);
    expect(pickRows(1, 5)).toEqual([0]);
    expect(pickRows(11, 5)).toEqual([0, 5, 10]);
    expect(pickRows(12, 5)).toEqual([0, 5, 10, 11]);
    expect(pickRows(3, 1)).toEqual([0, 1, 2]);
    expect(pickRows(3, 0)).toEqual([0, 1, 2]);
    const s = session();
    s.set('years', 12);
    const r = s.compileRows({ from: 'y0', next: 'step(row)', until: 'row.year >= years', cells: ['row.year'] }).evaluate(40, 5);
    expect(r.shown).toEqual([0, 5, 10, 12]);
    expect(values(r.cells)).toEqual([[0], [5], [10], [12]]);
  });

  it('takes a number as the first row', () => {
    const r = session().compileRows({ from: '1', next: 'row * 2', until: 'row >= 100', cells: ['row', 'row / 2'] }).evaluate(50);
    expect(values(r.cells).map(c => c[0])).toEqual([1, 2, 4, 8, 16, 32, 64, 128]);
  });
});

describe('row', () => {
  it('is the current row in next, until and cells, but not in from', () => {
    const rows = session().compileRows({ from: 'row', next: 'row', cells: [] });
    expect(rows.problems.map(p => [p.part, p.diagnostic.message])).toEqual([['from', '"row" is the current row; from gives the first row, so it can\'t read row']]);
    expect(rows.evaluate(5).end).toMatchObject({ kind: 'error', part: 'from' });
  });

  it('shadows a document name row inside the generator only; from still reads the document row', () => {
    const s = session(`${SAVINGS}\nrow = 7`);
    const r = s.compileRows({ from: 'row', next: 'row + 1', until: 'row >= 9', cells: ['row'] }).evaluate(10);
    expect(values(r.cells)).toEqual([[7], [8], [9]]);
    expect(s.compile('row').evaluate()).toEqual({ kind: 'value', value: 7 });
  });

  it('is shadowed by a block local of the same name, and never seen inside a function body', () => {
    const s = session();
    const r = s.compileRows({ from: 'y0', next: 'step(row)', cells: ['{ row = 5; row * 2 }', 'row.year'] }).evaluate(2);
    expect(values(r.cells)).toEqual([[10, 0], [10, 1]]);
    const bad = session(`${SAVINGS}\nfn peek(x) row.year`);
    expect(bad.program.diagnostics.some(d => d.message.includes('unknown name "row"'))).toBe(true);
  });

  it('has the type of from: fields are checked, and a record must be read through a field', () => {
    const rows = session().compileRows({ from: 'y0', next: 'step(row)', cells: ['row.years', 'row', 'row.paid'] });
    expect(rows.problems.map(p => [p.part, p.diagnostic.message])).toEqual([
      [0, '"row" has no field "years"; did you mean "year"? It has year, balance, paid'],
      [1, '"row" is a record { year, balance, paid }; use a field, such as row.year'],
    ]);
    const r = rows.evaluate(2);
    expect(values(r.cells)[1]).toEqual(['⚠ "row" has no field "years"; did you mean "year"? It has year, balance, paid', '⚠ "row" is a record { year, balance, paid }; use a field, such as row.year', 1100]);
    const num = session().compileRows({ from: '1', next: 'row + 1', cells: ['row.x'] });
    expect(num.problems[0]!.diagnostic.message).toBe('"row" is a number, not a record, so it has no field "x"');
  });

  it('requires next to give the same type as from', () => {
    const msg = (from: string, next: string) => session().compileRows({ from, next, cells: [] }).problems.map(p => [p.part, p.diagnostic.message]);
    expect(msg('y0', 'row.year')).toEqual([['next', 'next must give a record { year, balance, paid }, like from; it gives a number']]);
    expect(msg('1', 'y0')).toEqual([['next', 'next must give a number, like from; it gives a record { year, balance, paid }']]);
    expect(msg('y0', '{ year: 1, balance: 2 }')).toEqual([['next', 'next must give a record with the same fields as from: { year, balance, paid } and { year, balance }; only one has "paid"']]);
    expect(msg('y0', 'row with { year: row.year + 1 }')).toEqual([]);
  });
});

describe('errors and limits', () => {
  it('stops at an error in until, keeping that row; an error in next keeps the rows so far', () => {
    const s = session();
    const until = s.compileRows({ from: 'y0', next: 'step(row)', until: '1 / (row.year - 2) > 9', cells: ['row.year'] }).evaluate(40);
    expect(values(until.cells)).toEqual([[0], [1], [2]]);
    expect(until.end).toMatchObject({ kind: 'error', part: 'until', row: 2, message: 'division by zero' });
    const next = s.compileRows({ from: '1', next: 'if(row < 3, row + 1, 1 / 0)', cells: ['row'] }).evaluate(40);
    expect(values(next.cells)).toEqual([[1], [2], [3]]);
    expect(next.end).toMatchObject({ kind: 'error', part: 'next', row: 2, message: 'division by zero' });
    const from = s.compileRows({ from: '1 / 0', next: 'row', cells: [] }).evaluate(40);
    expect(from).toMatchObject({ count: 0, end: { kind: 'error', part: 'from', row: 0 } });
  });

  it('shows an error in one field only where it is read; the rows go on', () => {
    const r = session().compileRows({ from: '{ a: 1, b: 1 }', next: 'row with { a: row.a + 1, b: 1 / (row.a - 2) }', cells: ['row.a', 'row.b'] }).evaluate(4);
    expect(values(r.cells)).toEqual([[1, 1], [2, -1], [3, '⚠ division by zero'], [4, 1]]);
    expect(r.end).toEqual({ kind: 'max' });
  });

  // A host nesting limit of 100 levels: a chain of rows must not nest one level per row.
  const shallow = () => session(SAVINGS, { maxSourceLength: 65536, maxDefinitions: 2000, maxSteps: 1_000_000, maxDepth: 20 });

  it('keeps a failed field failed, so a chain of 200 rows reads it without nesting deeper', () => {
    // Each row's b reads the previous row's b: once b fails, every later b fails with the same error.
    const r = shallow().compileRows({ from: '{ a: 0, b: 1 }', next: 'row with { a: row.a + 1, b: if(row.a == 3, 1 / 0, row.b + 1) }', cells: ['row.b'] }).evaluate(200, 50);
    expect(values(r.cells)).toEqual([[1], ['⚠ division by zero'], ['⚠ division by zero'], ['⚠ division by zero'], ['⚠ division by zero']]);
  });

  it('finishes each row, so a field read only at the end of a long chain is not nested 200 rows deep', () => {
    const r = shallow().compileRows({ from: '{ n: 0, acc: 0 }', next: 'row with { n: row.n + 1, acc: row.acc + row.n }', until: 'row.n >= 199', cells: ['row.acc'] }).evaluate(200, 200);
    expect(r.shown).toEqual([0, 199]);
    expect(values(r.cells)).toEqual([[0], [19701]]);
  });

  it('does not compute a row past the limit', () => {
    const r = session().compileRows({ from: '1', next: 'if(row < 3, row + 1, 1 / 0)', cells: ['row'] }).evaluate(3);
    expect(r).toMatchObject({ count: 3, end: { kind: 'max' } });
  });

  it('charges every row and cell to one step budget', () => {
    const limits = { maxSourceLength: 65536, maxDefinitions: 2000, maxSteps: 400, maxDepth: 200 };
    const s = session(SAVINGS, limits);
    s.set('years', 40);
    const rows = s.compileRows({ from: 'y0', next: 'step(row)', until: 'row.year >= years', cells: ['row.balance'] });
    const r = rows.evaluate(40);
    expect(r.count).toBeLessThan(41);
    expect(r.end).toMatchObject({ kind: 'error', message: 'the calculation took too many steps (limit 400)' });
    s.set('years', 2);
    expect(rows.evaluate(40).end).toEqual({ kind: 'until' });
  });

  it('lists every document name it can read', () => {
    const rows = session(`${SAVINGS}\ninput cap = 9 in 0..99`).compileRows({ from: 'y0', next: 'step(row)', until: 'row.year >= years', cells: ['row.balance + cap'] });
    expect([...rows.deps].sort()).toEqual(['cap', 'rate', 'y0.balance', 'y0.paid', 'y0.year', 'years']);
  });

  it('reports a syntax error in a cell by its index and leaves the others working', () => {
    const rows = session().compileRows({ from: 'y0', next: 'step(row)', cells: ['row.year', 'row.year +'] });
    expect(rows.problems.map(p => p.part)).toEqual([1]);
    expect(values(rows.evaluate(2).cells)[1]![0]).toBe(1);
  });
});

describe('shared nested records in a row (#378 review)', () => {
  // d(n) returns a record whose t field has 2^levels paths to the same few subrecords.
  const deep = (levels: number) => {
    const defs = ['a0 = {v: n}'];
    for (let i = 1; i <= levels; i++) defs.push(`a${i} = {x: a${i - 1}, y: a${i - 1}}`);
    return `fn d(n) { ${defs.join('; ')}; {v: n, t: a${levels}} }`;
  };
  it('finishes a row with exponentially many field paths in bounded time', () => {
    const s = createSession(parse([{ id: 'r', text: deep(40) }]));
    const started = Date.now();
    const r = s.compileRows({ from: 'd(1)', next: 'd(row.v + 1)', until: 'row.v >= 3', cells: ['row.v'] }).evaluate(5);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(r.cells.map(c => c[0])).toEqual([1, 2, 3].map(value => ({ kind: 'value', value })));
  }, 10000);
});

describe('arrays in generated rows (#376, #378 integration)', () => {
  const s = () => createSession(parse([{ id: 'r', text: 'xs = [1, 2, 3]' }]));
  const messages = (spec: Parameters<ReturnType<typeof s>['compileRows']>[0]) => s().compileRows(spec).problems.map(p => [p.part, p.diagnostic.message]);
  it('rejects an array as a row, in from or in next', () => {
    expect(messages({ from: '[1, 2]', next: 'row', cells: [] })).toEqual([['from', expect.stringMatching(/is an array; use sum/)]]);
    expect(messages({ from: 'xs', next: 'row', cells: [] })).toEqual([['from', expect.stringMatching(/"xs" is an array; use sum\(xs\)/)]]);
    expect(messages({ from: '1', next: '[row]', cells: [] })).toEqual([['next', expect.stringMatching(/is an array; use sum/)]]);
  });
  it('rejects an array-valued cell with the array message, and reads an array through sum()', () => {
    expect(messages({ from: '1', next: 'row + 1', cells: ['xs'] })).toEqual([[0, expect.stringMatching(/"xs" is an array/)]]);
    const r = s().compileRows({ from: '1', next: 'row + 1', until: 'row >= 2', cells: ['row + sum(xs)'] }).evaluate(5);
    expect(r.cells.map(c => c[0])).toEqual([7, 8].map(value => ({ kind: 'value', value })));
  });
});

it('tracks inputs behind arrays read by generated cells and called functions', () => {
  const p = parse([{ id: 'r', text: 'input n = 3 in 1..10\nxs = range(1, n)\nys = for x in xs do x * 2\nfn identity(x) x' }]);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  for (const cell of ['sum(xs)', 'identity(sum(ys))']) {
    const rows = s.compileRows({ from: '0', next: 'row + 1', until: 'row >= 0', cells: [cell] });
    expect(rows.problems).toEqual([]);
    expect(rows.deps.has('n'), cell).toBe(true);
  }
});

describe('rows= (#517)', () => {
  const SCAN = `${SAVINGS}\npath = scan r = y0 for i in range(1, years) do step(r)\nnums = range(1, years)`;
  const viaNext = (s: ReturnType<typeof session>, until: string, max: number, every = 1) =>
    s.compileRows({ from: 'y0', next: 'step(row)', until, cells: ['row.year', 'row.balance', 'row.paid'] }).evaluate(max, every);

  it('gives from and then the elements of rows, with the same cells and end as next=', () => {
    const s = session(SCAN);
    const rows = s.compileRows({ from: 'y0', rows: 'path', until: 'row.year >= 3', cells: ['row.year', 'row.balance', 'row.paid'] });
    expect(rows.problems).toEqual([]);
    for (const years of [0, 2, 3, 5, 9, 12]) {
      s.set('years', years);
      for (const [until, max, every] of [['row.year >= 3', 40, 1], ['row.year >= 0', 40, 1], ['row.year >= 99', 10, 1], ['row.year >= 99', 10, 3], ['row.year >= 99', 40, 1]] as const) {
        const a = s.compileRows({ from: 'y0', rows: 'path', until, cells: ['row.year', 'row.balance', 'row.paid'] }).evaluate(max, every);
        const b = viaNext(s, until, max, every);
        if (a.end.kind === 'done') {
          // rows ran out first: next= would go on, so compare the rows that exist.
          expect(a.count, `${years} ${until} ${max}`).toBe(years + 1);
          expect(values(a.cells)).toEqual(values(viaNext(s, `row.year >= ${years}`, max, every).cells));
        } else expect(a, `${years} ${until} ${max}`).toEqual(b);
      }
    }
  });

  it('ends with done when rows runs out before until and the limit, and with max at the limit', () => {
    const s = session(SCAN);
    expect(s.compileRows({ from: 'y0', rows: 'path', until: 'row.year >= 99', cells: [] }).evaluate(40)).toMatchObject({ count: 6, end: { kind: 'done' } });
    expect(s.compileRows({ from: 'y0', rows: 'path', until: 'row.year >= 99', cells: [] }).evaluate(6)).toMatchObject({ count: 6, end: { kind: 'max' } });
    expect(s.compileRows({ rows: 'path', cells: ['row.year'] }).evaluate(3)).toMatchObject({ count: 3, end: { kind: 'max' } });
    expect(s.compileRows({ rows: 'path', cells: ['row.year'] }).evaluate(40)).toMatchObject({ count: 5, end: { kind: 'done' } });
    s.set('years', 0);
    expect(s.compileRows({ rows: 'path', cells: [] }).evaluate(40)).toMatchObject({ count: 0, end: { kind: 'done' } });
    expect(s.compileRows({ from: 'y0', rows: 'path', cells: [] }).evaluate(40)).toMatchObject({ count: 1, end: { kind: 'done' } });
  });

  it('takes arrays of numbers, and reads rows that depend on inputs', () => {
    const s = session(SCAN);
    const rows = s.compileRows({ from: '0', rows: 'nums', cells: ['row * 10'] });
    expect(rows.problems).toEqual([]);
    expect(values(rows.evaluate(40).cells)).toEqual([[0], [10], [20], [30], [40], [50]]);
    expect(rows.deps.has('years')).toBe(true);
    s.set('years', 2);
    expect(values(rows.evaluate(40).cells)).toEqual([[0], [10], [20]]);
  });

  it('reports problems in rows at their part', () => {
    const s = session(SCAN);
    const problem = (spec: Parameters<typeof s.compileRows>[0]) => s.compileRows(spec).problems.map(p => [p.part, p.diagnostic.message]);
    expect(problem({ rows: 'y0', cells: [] })).toEqual([['rows', 'rows needs an array of rows, such as a scan result; this is a record']]);
    expect(problem({ rows: 'years', cells: [] })).toEqual([['rows', 'rows needs an array of rows, such as a scan result; this is a number']]);
    expect(problem({ from: 'y0', rows: 'nums', cells: [] })).toEqual([['rows', 'every element of rows must be a record { year, balance, paid }, like from; its elements are numbers']]);
    expect(problem({ from: '1', rows: 'path', cells: [] })).toEqual([['rows', 'every element of rows must be a number, like from; its elements are records { year, balance, paid }']]);
    expect(problem({ rows: 'for i in nums do row', cells: [] })[0]?.[0]).toBe('rows');
    expect(problem({ rows: 'path', cells: ['row.nope'] })[0]?.[0]).toBe(0);
    // An empty array literal takes its rows' type from from.
    expect(problem({ from: 'y0', rows: '[]', cells: ['row.year'] })).toEqual([]);
    expect(s.compileRows({ from: 'y0', rows: '[]', cells: ['row.year'] }).evaluate(5)).toMatchObject({ count: 1, end: { kind: 'done' } });
    const broken = s.compileRows({ rows: 'y0', cells: [] }).evaluate(5);
    expect(broken.end).toMatchObject({ kind: 'error', part: 'rows' });
  });

  it('charges the scan and every shown row to one step budget', () => {
    const limits = { maxSourceLength: 65536, maxDefinitions: 2000, maxSteps: 400, maxDepth: 200 };
    const s = session(SCAN, limits);
    s.set('years', 40);
    const r = s.compileRows({ from: 'y0', rows: 'path', cells: ['row.balance'] }).evaluate(40);
    expect(r.end).toMatchObject({ kind: 'error', part: 'rows' });
    expect(r.end.kind === 'error' && r.end.message).toMatch(/the calculation took too many steps \(limit 400\)$/);
  });
});

describe('rows= errors (#518 review)', () => {
  const SCAN = `${SAVINGS}\nfn heavy(i) sum(for k in range(1, 30) do k * i)\nwide = for i in range(1, 40) do { a: i, b: heavy(i) }`;
  it('keeps from when rows fails, as next= does, and numbers the row an element fails at', () => {
    const s = session(SAVINGS);
    const failed = s.compileRows({ from: '0', rows: 'range(1, 100000000)', cells: ['row'] }).evaluate(3);
    expect(failed.count).toBe(1);
    expect(values(failed.cells)).toEqual([[0]]);
    expect(failed.end).toMatchObject({ kind: 'error', part: 'rows', row: 1 });
    // until holds for from, or the limit is 1: from is the last row anyway, with no error.
    expect(s.compileRows({ from: '0', rows: 'range(1, 100000000)', until: 'row == 0', cells: [] }).evaluate(3).end).toEqual({ kind: 'until' });
    expect(s.compileRows({ from: '0', rows: 'range(1, 100000000)', cells: [] }).evaluate(1).end).toEqual({ kind: 'max' });
    const limits = { maxSourceLength: 65536, maxDefinitions: 2000, maxSteps: 3000, maxDepth: 200 };
    const r = session(SCAN, limits).compileRows({ rows: 'wide', cells: ['row.b'] }).evaluate(40);
    expect(r.end).toMatchObject({ kind: 'error', part: 'rows' });
    expect(r.end.kind === 'error' && r.end.row).toBeGreaterThan(0);
  });
});
