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

it('savings-years: each year is the last one grown, plus the yearly addition', () => {
  const { calc } = extract(read('../../../examples/savings-years.md'));
  const s = createSession(parse([{ id: 'c', text: calc }]));
  expect(s.get('y5')).toEqual({ kind: 'record', fields: ['balance', 'paid', 'growth'] });
  let balance = 10000, paid = 10000, growth = 0;
  for (let y = 1; y <= 5; y++) {
    const earned = balance * 5 / 100;
    balance = balance + earned + 1200; paid += 1200; growth += earned;
    expect(s.get(`y${y}.balance`)).toEqual({ kind: 'value', value: balance });
    expect(s.get(`y${y}.paid`)).toEqual({ kind: 'value', value: paid });
    expect(s.get(`y${y}.growth`)).toEqual({ kind: 'value', value: growth });
  }
  expect(s.set('rate', 0)).toBeUndefined();
  expect(s.get('y5.balance')).toEqual({ kind: 'value', value: 16000 });
  expect(s.compile('year(y5).balance - y5.balance').evaluate()).toEqual({ kind: 'value', value: 1200 });
});
