import { describe, expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

/** A document whose `b` has an error, and the messages after the one of `b`. */
const document = (...lines: string[]) => parse([{ id: 'c', text: ['z = none', 'b = w', ...lines].join('\n') }]);
function messages(...lines: string[]): string[] {
  const [first, ...rest] = document(...lines).diagnostics.map(d => `${d.span.line}: ${d.message.replace(/; .*/, '')}`);
  expect(first).toBe('2: unknown name "w"');
  return rest;
}

describe('a loop that reads a broken value as its state (#929)', () => {
  it.each([
    ['fold', 'v = fold x = b for y in [1, 2] do { a: z, b: x }'],
    ['scan', 'v = scan x = b for y in [1, 2] do { a: z, b: x }'],
    ['a fold that nests arrays', 'v = fold x = b for y in [1, 2] do [{ a: z, b: x }]'],
    ['a step with a broken value', 'v = fold x = 0 for y in [1, 2] do fold s = b for i in [1] do { a: z, c: x }'],
    ['a fold in a fold', 'v = fold x = b for y in [1, 2] do fold s = x for i in [1, 2] do { a: z, b: s }'],
  ])('has no message of its own, and the rest of the document is checked: %s', (_loop, line) => {
    expect(messages(line, 'u = if z then 1 else 2')).toEqual(['4: "z" can be missing, and a condition needs a number']);
  });

  it('still has the problems of its steps, and of what reads it', () => {
    expect(messages('v = fold x = b for y in [1, 2] do if z then x else 1')).toEqual(['3: "z" can be missing, and a condition needs a number']);
    // The second step reads what the first one gives.
    for (const loop of ['fold', 'scan']) expect(messages(`v = ${loop} x = b for y in [1, 2] do if x > 1 then none else 1`)).toEqual([expect.stringContaining('3: "x" can be missing')]);
    expect(messages('v = fold x = b for y in [1, 2] do { a: z, b: 1 }', 'u = if v.a then 1 else 2')).toEqual([expect.stringContaining('4: "v.a" can be missing')]);
  });

  it('is the same for generated rows', () => {
    const session = createSession(document('k = { a: 1, b: 1 }'));
    const problems = (from: string, next: string) => session.compileRows({ from, next, cells: ['1'] }).problems.map(({ part, diagnostic }) => `${part}: ${diagnostic.message.replace(/; .*/, '')}`);
    expect(problems('b', '{ a: z, b: row }')).toEqual([]);
    expect(problems('0', 'fold s = b for i in [1] do { a: z, c: row }')).toEqual([]);
    expect(problems('b', 'if row > 1 then none else 1')).toEqual([expect.stringContaining('next: "row" can be missing')]);
    expect(problems('b', 'if z then row else row')).toEqual(['next: "z" can be missing, and a condition needs a number']);
    // With a known type the steps go on until nothing changes.
    expect(createSession(document('k = { a: 1, b: 1, c: 1 }')).compileRows({ from: 'k', next: '{ a: z, b: row.a, c: row.b }', until: 'row.c > 1', cells: ['1'] }).problems.map(({ part }) => part)).toEqual(['until']);
  });
});
