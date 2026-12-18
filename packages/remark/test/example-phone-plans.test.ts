import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createSession, parse } from '@vchernoy/calc';
import { renderActive } from '../src/index.js';

// "Five phone plans, one table" (#507): an array of records gives the same bills, cheapest plan
// and count as the plain calculation, across the slider's range.
const md = readFileSync(new URL('../../../examples/phone-plans.md', import.meta.url), 'utf8');
const calc = [...md.matchAll(/```calc\n([\s\S]*?)\n```/g)].map(m => m[1]).join('\n');
const plans = [[10, 2, 4], [15, 5, 3], [20, 10, 2], [30, 20, 1], [45, 40, 0]] as const;

it('computes every bill, the cheapest plan and the plans that cover the usage', () => {
  const program = parse([{ id: 'c', text: calc }]);
  expect(program.diagnostics).toEqual([]);
  const s = createSession(program);
  const value = (name: string) => {
    const r = s.get(name);
    if (r?.kind !== 'value') throw new Error(`${name}: ${JSON.stringify(r)}`);
    return r.value;
  };
  for (let gb = 0; gb <= 40; gb++) {
    expect(s.set('gb', gb)).toBeUndefined();
    const bills = plans.map(([fee, included, extra]) => fee + Math.max(gb - included, 0) * extra);
    const cheapest = Math.min(...bills);
    expect(s.get('bills')).toEqual({ kind: 'array', items: bills });
    expect(value('cheapest')).toBe(cheapest);
    // One fold finds the first cheapest plan as a whole row (CALC-NESTED milestone 4a, #483).
    expect(value('best.plan')).toBe(bills.indexOf(cheapest) + 1);
    expect(value('best.included')).toBe(plans[bills.indexOf(cheapest)]![1]);
    expect(value('covered')).toBe(plans.filter(([, included]) => included >= gb).length);
  }
  expect(s.get('plans')).toEqual({ kind: 'array', element: 'record', items: plans.map(([fee, included, extra]) => ({ fee, included, extra })) });
});

it('renders the table with one row per plan', () => {
  const { html, messages } = renderActive(md, { locale: 'en-US' });
  expect(messages).toEqual([]);
  const table = html.slice(html.indexOf('<table'), html.indexOf('</table>'));
  expect(table.match(/<tr/g)?.length).toBe(6);
  expect(table).toContain('>45<');
  // The rows are the computed records of `rows` (#517).
  expect(html).toContain('data-active-row-rows="rows"');
  // The chart is generated from the same records: one bar per plan, labeled from row.plan.
  const chart = html.slice(html.indexOf('<figure'), html.indexOf('</figure>'));
  expect(chart.match(/data-active-row-rows="rows"/g)).toHaveLength(1);
  expect([...chart.matchAll(/class="active-chart-label">([^<]*)</g)].map(m => m[1])).toEqual(['Plan 1', 'Plan 2', 'Plan 3', 'Plan 4', 'Plan 5']);
  expect(chart).toContain('data-active-bar-values="34,24,20,30,45"');
});
