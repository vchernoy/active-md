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

it('the throughput demo reaches the rate limit at exactly `enough` concurrent requests', () => {
  const text = /```calc\n([\s\S]*?)```/.exec(source)![1]!;
  const session = createSession(parse([{ id: 'demo', text }]));
  const value = (name: string) => { const result = session.get(name); if (result?.kind !== 'value') throw new Error(name); return result.value; };
  // Pairs where dividing the latency by 1000 first used to round `enough` one too high.
  for (const [latencyMs, rateLimit, enough] of [[70, 100, 7], [35, 200, 7], [68, 750, 51], [17, 1000, 17], [200, 20, 4]] as const) {
    session.set('latencyMs', latencyMs);
    session.set('rateLimit', rateLimit);
    expect(value('enough')).toBe(enough);
    session.set('concurrency', Math.min(enough, 32));
    if (enough <= 32) {
      expect(value('throughput')).toBe(rateLimit);
      expect(value('limitUsed')).toBe(1);
      session.set('concurrency', enough - 1);
      expect(value('limitUsed')).toBeLessThan(1);
    }
  }
});

it('prices LLM input and output separately over 30 days and handles zero traffic', () => {
  const markdown = readFileSync(new URL('../../../examples/llm-token-cost.md', import.meta.url), 'utf8');
  expect(renderActive(markdown).messages).toEqual([]);
  const text = /```calc\n([\s\S]*?)```/.exec(markdown)![1]!;
  const program = parse([{ id: 'llm-token-cost', text }]);
  expect(program.diagnostics).toEqual([]);
  const session = createSession(program);
  // 60 million input tokens at $2 and 15 million output tokens at $10.
  expect(session.get('inputCost')).toEqual({ kind: 'value', value: 120 });
  expect(session.get('outputCost')).toEqual({ kind: 'value', value: 150 });
  expect(session.get('total')).toEqual({ kind: 'value', value: 270 });
  expect(session.set('outputRate', 0.5)).toBeUndefined();
  expect(session.get('total')).toEqual({ kind: 'value', value: 127.5 });
  expect(session.set('requests', 0)).toBeUndefined();
  expect(session.get('total')).toEqual({ kind: 'value', value: 0 });
});
