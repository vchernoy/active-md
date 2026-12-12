import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createSession, parse, type Result } from '@vchernoy/calc';
import { renderActive } from '../src/index.js';

// Examples rewritten with records (0.22.0): every binding, in document order, gives exactly the
// result it gave before, across each input's range. Names that exist in both versions agree too.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** The calc source and every binding expression of a document, in order. */
function extract(md: string): { calc: string; bindings: string[] } {
  const calc = [...md.matchAll(/```calc\n([\s\S]*?)\n```/g)].map(m => m[1]).join('\n');
  const body = md.replace(/```calc\n[\s\S]*?\n```/g, '');
  const bindings: string[] = [];
  const re = /:value\[([^\]]*)\]|\{\{([^}]*)\}\}|\b(?:value|bad|good|values|max|min|width|height)=(?:"([^"]*)"|([A-Za-z_][\w.]*))|:::+when\[([^\]]*)\]|::when\[([^\]]*)\]/g;
  for (const m of body.matchAll(re)) {
    const e = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6])!.split('|')[0]!.trim();
    if (e && e !== 'value') bindings.push(e); // {{value}} in an option label is the option's own number
  }
  return { calc, bindings };
}

/** Each input at its range ends, its default and a value in between; all combinations. */
function cases(calc: string): Record<string, number>[] {
  const inputs = parse([{ id: 'c', text: calc }]).inputs;
  return inputs.reduce<Record<string, number>[]>((rows, d) => {
    const { min, max } = d.range ?? { min: d.default, max: d.default };
    const values = d.name === 'preset' ? [1, 2, 3, 4, 5, 6, 7, 8] : [...new Set([min, d.default, (min + d.default) / 2 + 0.37, max])];
    return rows.flatMap(row => values.map(v => ({ ...row, [d.name]: v })));
  }, [{}]);
}

function runner(calc: string) {
  const program = parse([{ id: 'c', text: calc }]);
  expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const keys = [...program.names.keys()].filter(n => program.names.get(n)!.kind !== 'function');
  return (bindings: readonly string[], values: Record<string, number>) => {
    const s = createSession(program);
    for (const [k, v] of Object.entries(values)) expect(s.set(k, v)).toBeUndefined();
    return { names: new Map(keys.map(n => [n, s.get(n)])), bindings: bindings.map((b): Result => s.compile(b).evaluate()) };
  };
}

for (const name of ['monitor', 'running-pace']) {
  it(`${name}: same results for every binding after the rewrite with records`, () => {
    const before = extract(read(`./fixtures/example-baselines/${name}.pre-records.md`));
    const source = read(`../../../examples/${name}.md`);
    const after = extract(source);
    expect(after.calc).toMatch(/\{ \w+: /);
    expect(after.bindings).toHaveLength(before.bindings.length);
    expect(after.bindings).not.toEqual(before.bindings);
    const runBefore = runner(before.calc), runAfter = runner(after.calc);
    for (const values of cases(before.calc)) {
      const old = runBefore(before.bindings, values);
      const now = runAfter(after.bindings, values);
      old.bindings.forEach((expected, i) => {
        expect(expected.kind, before.bindings[i]).toBe('value');
        expect(now.bindings[i], `${name}: ${after.bindings[i]} (was ${before.bindings[i]}) ${JSON.stringify(values)}`).toEqual(expected);
      });
      for (const [key, expected] of old.names) if (now.names.has(key)) expect(now.names.get(key), `${name}: ${key}`).toEqual(expected);
    }
    const rendered = renderActive(source, { locale: 'en-US' });
    expect(rendered.messages).toEqual([]);
    expect(rendered.html).not.toContain('katex-error');
  }, 30_000);
}

it('savings-years: each generated year is the last one grown, plus the yearly addition (#365)', () => {
  const md = read('../../../examples/savings-years.md');
  const { calc } = extract(md);
  const s = createSession(parse([{ id: 'c', text: calc }]));
  expect(s.get('y0')).toEqual({ kind: 'record', fields: ['year', 'balance', 'paid', 'growth'] });
  const rows = s.compileRows({ from: 'y0', next: 'year(row)', until: 'row.year >= years', cells: ['row.year', 'row.balance', 'row.paid', 'row.growth'] });
  expect(rows.problems).toEqual([]);
  // The table's rows, by hand, and the one-step formula behind the sentences, which must agree with the last row.
  for (const [start, add, rate, years] of [[10000, 1200, 5, 10], [0, 100000, 20, 40], [1000000, 0, 0, 1], [12345, 678, 9.5, 23]] as const) {
    for (const [k, v] of Object.entries({ start, add, rate, years })) expect(s.set(k, v)).toBeUndefined();
    const r = rows.evaluate(41);
    expect(r.end).toEqual({ kind: 'until' });
    expect(r.count).toBe(years + 1);
    let balance = start, paid = start, growth = 0;
    r.cells.forEach((cells, y) => {
      expect(cells).toEqual([y, balance, paid, growth].map(value => ({ kind: 'value', value })));
      const earned = balance * rate / 100;
      balance = balance + earned + add; paid += add; growth += earned;
    });
    const last = r.cells.at(-1)!.map(c => (c as { value: number }).value);
    for (const [i, field] of [[1, 'balance'], [2, 'paid'], [3, 'growth']] as const) {
      // Within a relative 1e-9: the loop and the formula round differently only in the last digits.
      expect(Math.abs((s.get(`final.${field}`) as { value: number }).value - last[i]!)).toBeLessThan(1e-9 * Math.max(1, Math.abs(last[i]!)));
    }
  }
  // The example spells the generator the same way in the table and both charts.
  expect(md.match(/from=y0 next="year\(row\)" until="row.year >= years" limit=41/g)).toHaveLength(3);
});
