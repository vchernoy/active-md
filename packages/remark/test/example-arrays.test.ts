import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createSession, parse } from '@vchernoy/calc';

// "What do I need on the final?" (#376): the array-based names agree with the same calculation
// written without arrays, across the inputs' ranges.
const md = readFileSync(new URL('../../../examples/final-exam.md', import.meta.url), 'utf8');
const calc = [...md.matchAll(/```calc\n([\s\S]*?)\n```/g)].map(m => m[1]).join('\n');

it('computes the quiz statistics and the needed final score as plain arithmetic would', () => {
  const program = parse([{ id: 'c', text: calc }]);
  expect(program.diagnostics).toEqual([]);
  const s = createSession(program);
  const value = (name: string) => {
    const r = s.get(name);
    if (r?.kind !== 'value') throw new Error(`${name}: ${JSON.stringify(r)}`);
    return r.value;
  };
  const grid = [0, 37.5, 63, 100];
  for (const q1 of grid) for (const q4 of grid) for (const pass of [0, 70, 100]) for (const weight of [10, 40, 90]) {
    const q = [q1, 74, 91, q4];
    for (const [k, v] of Object.entries({ q1, q4, pass, weight })) expect(s.set(k, v)).toBeUndefined();
    const average = q.reduce((a, b) => a + b) / 4;
    const dropped = (q.reduce((a, b) => a + b) - Math.min(...q)) / 3;
    const needed = (a: number) => (80 - a * (1 - weight / 100)) / (weight / 100);
    expect(value('average')).toBeCloseTo(average, 9);
    expect(value('passed')).toBe(q.filter(x => x >= pass).length);
    expect(value('dropped')).toBeCloseTo(dropped, 9);
    expect(value('need')).toBeCloseTo(needed(average), 9);
    expect(value('needDropped')).toBeCloseTo(needed(dropped), 9);
  }
});
