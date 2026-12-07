import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { evaluate, parse } from '@vchernoy/calc';
import { renderActive } from '../src/index.js';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const matrix = (fields: Record<string, number[]>): Record<string, number>[] => Object.entries(fields).reduce<Record<string, number>[]>((rows, [key, values]) => rows.flatMap(row => values.map(value => ({ ...row, [key]: value }))), [{}]);
for (const [name, cases] of [
  ['loan-payment', matrix({ amount: [1000, 250000, 5000000], rate: [0.1, 5.5, 30], years: [1, 25, 40] })],
  ['free-fall', matrix({ h: [1, 20, 1000], planet: [0, 1, 2, 3, 4], custom: [1, 9.81, 30] })],
  ['compound-interest', matrix({ principal: [0, 10000, 10000000], rate: [0, 8, 30], years: [1, 10, 50] })],
] as const) {
  it(`${name}: retains every original result across ${cases.length} input combinations`, () => {
    const before = parse([{ id: 'baseline', text: read(`./fixtures/example-baselines/${name}.calc`) }]);
    const source = read(`../../../examples/${name}.md`);
    const after = parse([{ id: 'rewritten', text: /```calc\n([\s\S]*?)\n```/.exec(source)![1]! }]);
    expect(before.diagnostics).toEqual([]); expect(after.diagnostics).toEqual([]);
    for (const values of cases) {
      const oldResults = evaluate(before, new Map(Object.entries(values)));
      const newResults = evaluate(after, new Map(Object.entries(values)));
      for (const [key, expected] of oldResults) {
        expect(expected.kind, key).toBe('value');
        expect(newResults.get(key), `${name}: ${key} ${JSON.stringify(values)}`).toEqual(expected);
      }
      // Also exercise Markdown/KaTeX/chart compilation at these defaults.
      const markdown = source.replace(/^(input (\w+) = )([^\n]*?)( in |\n)/gm, (all, prefix, key, _value, end) => key in values ? `${prefix}${values[key as keyof typeof values]}${end}` : all);
      const rendered = renderActive(markdown, { locale: 'en-US' });
      expect(rendered.messages).toEqual([]); expect(rendered.html).not.toContain('katex-error');
    }
  });
}
