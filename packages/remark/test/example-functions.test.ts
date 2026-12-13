import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { expect, it } from 'vitest';
import { createSession, parse, type NameResult, type Result } from '@vchernoy/calc';
import { renderActive } from '../src/index.js';

// Examples rewritten with user functions (#275): every definition and every binding, in document
// order, gives exactly the result it gave before, across each input's range.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** The calc source and every binding expression of a document, in order. */
function extract(md: string): { calc: string; bindings: string[] } {
  const calc = [...md.matchAll(/```calc\n([\s\S]*?)\n```/g)].map(m => m[1]).join('\n');
  const body = md.replace(/```calc\n[\s\S]*?\n```/g, '');
  const bindings: string[] = [];
  const re = /:value\[([^\]]*)\]|\{\{([^}]*)\}\}|\b(?:value|bad|good|values|max|min)="([^"]*)"|:::+when\[([^\]]*)\]|::when\[([^\]]*)\]/g;
  for (const m of body.matchAll(re)) {
    const e = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5])!.split('|')[0]!.trim();
    if (e) bindings.push(e);
  }
  return { calc, bindings };
}

/** Each input at its range ends, its default and a value in between; all combinations. */
function cases(calc: string): Record<string, number>[] {
  const inputs = parse([{ id: 'c', text: calc }]).inputs;
  return inputs.reduce<Record<string, number>[]>((rows, d) => {
    const { min, max } = d.range ?? { min: d.default, max: d.default };
    const values = [...new Set([min, d.default, (min + d.default) / 2 + 0.37, max])];
    return rows.flatMap(row => values.map(v => ({ ...row, [d.name]: v })));
  }, [{}]);
}

const results = (calc: string, bindings: readonly string[], values: Record<string, number>): { names: Map<string, NameResult | undefined>; bindings: Result[] } => {
  const program = parse([{ id: 'c', text: calc }]);
  expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const s = createSession(program);
  for (const [k, v] of Object.entries(values)) s.set(k, v);
  const names = new Map([...program.names.keys()].filter(n => program.names.get(n)!.kind !== 'function').map(n => [n, s.get(n)]));
  return { names, bindings: bindings.map(b => s.compile(b).evaluate()) };
};

// running-pace was rewritten again with records (0.22.0); example-records.test.ts compares that
// version with this one, which this test checked against the original.
for (const name of ['loan-payment', 'free-fall', 'electricity-cost']) {
  it(`${name}: same results for every definition and binding after the rewrite with functions`, () => {
    const before = JSON.parse(read(`./fixtures/example-baselines/${name}.pre-functions.json`)) as { calc: string; bindings: string[] };
    const source = read(`../../../examples/${name}.md`);
    const after = extract(source);
    expect(after.calc).toMatch(/^fn /m);
    // Free fall has gained outputs since (anywhere in the document, e.g. the Sun's gravity in its
    // option label), so its original bindings are matched in order rather than by position.
    if (name !== 'free-fall') expect(after.bindings).toHaveLength(before.bindings.length);
    const all = cases(before.calc);
    const olds = all.map(values => results(before.calc, before.bindings, values));
    const nows = all.map(values => results(after.calc, after.bindings, values));
    all.forEach((values, c) => {
      for (const [key, expected] of olds[c]!.names) expect(nows[c]!.names.get(key), `${name}: ${key} ${JSON.stringify(values)}`).toEqual(expected);
    });
    let next = 0;
    before.bindings.forEach((was, i) => {
      const same = (j: number) => all.every((_, c) => isDeepStrictEqual(nows[c]!.bindings[j], olds[c]!.bindings[i]));
      while (next < after.bindings.length && !(name === 'free-fall' ? same(next) : true)) next++;
      expect(next, `${name}: no binding after #${next} gives the results of ${was}`).toBeLessThan(after.bindings.length);
      all.forEach((values, c) => expect(nows[c]!.bindings[next], `${name}: ${after.bindings[next]} (was ${was}) ${JSON.stringify(values)}`).toEqual(olds[c]!.bindings[i]));
      next++;
    });
    const rendered = renderActive(source, { locale: 'en-US' });
    expect(rendered.messages).toEqual([]);
    expect(rendered.html).not.toContain('katex-error');
  });
}
