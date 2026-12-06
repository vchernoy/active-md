import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createSession, parse } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';

const source = readFileSync(new URL('../../../examples/api-throughput.md', import.meta.url), 'utf8');
it('renders the canonical throughput demo and reaches the rate-limit plateau', () => {
  expect(renderActive(source).messages).toEqual([]);
  const text = /```calc\n([\s\S]*?)```/.exec(source)![1]!;
  const program = parse([{ id: 'demo', text }]);
  expect(program.diagnostics).toEqual([]);
  const session = createSession(program);
  const value = (name: string) => { const result = session.get(name); if (result?.kind !== 'value') throw new Error(name); return result.value; };
  expect(value('requestsNeeded')).toBe(10000);
  expect(value('minutes')).toBeCloseTo(33.3333);
  expect(session.set('concurrency', 4)).toBeUndefined();
  expect(value('throughput')).toBe(20);
  expect(value('minutes')).toBeCloseTo(8.3333);
  session.set('concurrency', 8);
  expect(value('minutes')).toBeCloseTo(8.3333);
  // Positive bounds prevent zero throughput/division even at the supported extremes.
  for (const [name, number] of [['latencyMs', 5000], ['rateLimit', 1], ['pageSize', 1]] as const) session.set(name, number);
  expect(Number.isFinite(value('minutes'))).toBe(true);
});

it('queue recovery uses spare capacity and keeps every accepted capacity finite', () => {
  const markdown = readFileSync(new URL('../../../examples/queue-recovery.md', import.meta.url), 'utf8');
  expect(renderActive(markdown).messages).toEqual([]);
  const text = /```calc\n([\s\S]*?)```/.exec(markdown)![1]!;
  const program = parse([{ id: 'queue', text }]);
  expect(program.diagnostics).toEqual([]);
  const session = createSession(program);
  expect(session.get('backlog')).toEqual({ kind: 'value', value: 60000 });
  for (const [capacity, spare, minutes] of [[150, 50, 20], [110, 10, 100], [100, 0], [90, -10], [0, -100]]) {
    expect(session.set('capacity', capacity!)).toBeUndefined();
    expect(session.get('spare')).toEqual({ kind: 'value', value: spare });
    const result = session.get('minutes');
    expect(result?.kind).toBe('value');
    if (result?.kind === 'value') expect(Number.isFinite(result.value)).toBe(true);
    if (minutes !== undefined) expect(result).toEqual({ kind: 'value', value: minutes });
  }
});
