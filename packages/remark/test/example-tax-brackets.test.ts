import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createSession, parse } from '@vchernoy/calc';
import { renderActive } from '../src/index.js';

// "Income tax by bracket": records holding arrays (CALC-NESTED milestone 4b, #526) give the same
// tax as the brackets worked out by hand, for every filing status.
const md = readFileSync(new URL('../../../examples/tax-brackets.md', import.meta.url), 'utf8');
const calc = [...md.matchAll(/```calc\n([\s\S]*?)\n```/g)].map(m => m[1]).join('\n');
const rates = [10, 12, 22, 24, 32, 35, 37];
const statuses = [
  { deduction: 16100, starts: [0, 12400, 50400, 105700, 201775, 256225, 640600] },
  { deduction: 32200, starts: [0, 24800, 100800, 211400, 403550, 512450, 768700] },
  { deduction: 24150, starts: [0, 17700, 67450, 105700, 201750, 256200, 640600] },
  { deduction: 16100, starts: [0, 12400, 50400, 105700, 201775, 256225, 384350] },
];

function byHand(status: (typeof statuses)[number], income: number) {
  const taxable = Math.max(0, income - status.deduction);
  const ends = [...status.starts.slice(1), Infinity];
  const parts = status.starts.map((start, i) => Math.max(0, Math.min(taxable, ends[i]!) - start));
  const tax = parts.reduce((t, part, i) => t + part * rates[i]! / 100, 0);
  // The marginal bracket is the last one starting at or below the taxable income.
  const last = status.starts.reduce((top, start, i) => (start <= taxable ? i : top), 0);
  return { taxable, tax, top: rates[last]! };
}

it('matches the brackets worked out by hand for every filing status', () => {
  const program = parse([{ id: 'c', text: calc }]);
  expect(program.diagnostics).toEqual([]);
  const s = createSession(program);
  const value = (name: string) => {
    const r = s.get(name);
    if (r?.kind !== 'value') throw new Error(`${name}: ${JSON.stringify(r)}`);
    return r.value;
  };
  for (let filing = 1; filing <= 4; filing++) {
    expect(s.set('filing', filing)).toBeUndefined();
    for (const income of [0, 10000, 16100, 50000, 66500, 90000, 121800, 250000, 500000, 700000, 2000000]) {
      expect(s.set('income', income)).toBeUndefined();
      const expected = byHand(statuses[filing - 1]!, income);
      expect(value('taxable')).toBe(expected.taxable);
      expect(value('owed')).toBeCloseTo(expected.tax, 6);
      expect(value('top.rate')).toBe(expected.top);
      // At a bracket boundary the next dollar is taxed at the next rate (single, $66,500: 22%).
      if (filing === 1 && income === 66500) expect(value('top.rate')).toBe(22);
      expect(s.get('b.starts')).toEqual({ kind: 'array', items: [...statuses[filing - 1]!.starts, 1e20] });
    }
  }
});

it('applies both rates when a dollar of income crosses a bracket boundary', () => {
  const session = createSession(parse([{ id: 'c', text: calc }]));
  expect(session.set('income', 66499.50)).toBeUndefined();
  expect(session.get('top.rate')).toEqual({ kind: 'value', value: 12 });
  const before = session.get('owed');
  expect(session.set('income', 66500.50)).toBeUndefined();
  expect(session.get('top.rate')).toEqual({ kind: 'value', value: 22 });
  const after = session.get('owed');
  if (before?.kind !== 'value' || after?.kind !== 'value') throw new Error('Expected numeric tax results');
  expect(after.value - before.value).toBeCloseTo(0.17, 8);

  const rendered = renderActive(md);
  expect(rendered.messages).toEqual([]);
  expect(rendered.html).toContain('for additional income within this bracket.');
  expect(rendered.html).toContain('each portion is taxed at its own rate.');
});
