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

  it('is followed until nothing changes, however many steps a missing number needs (#950)', () => {
    const chain = (x: string, last: (value: string) => string) => (bad: string) => `{ bad: ${bad}, a: ${x}.a, c: ${x}.a, d: ${x}.c, e: ${x}.d, f: ${x}.e, g: ${last(`${x}.f`)} }`;
    for (const [last, read] of [[(value: string) => value, 'g'], [(value: string) => `{ p: { q: [${value}] } }`, 'g.p.q[0]']] as const) {
      const first = `k = { bad: b, a: none, c: 0, d: 0, e: 0, f: 0, g: ${last('0')} }`;
      for (const bad of ['bad', 'bad with { p: none }']) {
        const session = createSession(document(first));
        const { problems } = session.compileRows({ from: 'k', next: chain('row', last)(`row.${bad}`), cells: [`row.${read} + 1`] });
        expect(problems.map(({ part, diagnostic }) => `${part}: ${diagnostic.message.replace(/; .*/, '')}`), read).toEqual(['0: this number can be missing, and a value is needed here']);
        expect(messages(first, `v = fold x = k for y in [1, 2, 3, 4, 5, 6] do ${chain('x', last)(`x.${bad}`)}`, `t = v.${read}`, 'u = if t then 1 else 2'), read).toEqual([expect.stringContaining('6: "t" can be missing')]);
      }
    }
  });

  it('keeps what can be missing in a part with a known type, however deep', () => {
    const nest = (value: string, depth = 30) => '['.repeat(depth) + value + ']'.repeat(depth), deep = `deep${'[0]'.repeat(30)}`;
    const found = (first: string, next: (x: string) => string) => {
      const { problems } = createSession(document(first)).compileRows({ from: 'k', next: next('row'), cells: [`row.${deep} + 1`] });
      expect(problems.map(({ part }) => part), first).toEqual([0]);
      for (const loop of ['fold', 'scan']) {
        const end = loop === 'scan' ? '[0]' : '';
        expect(messages(first, `v = ${loop} x = k for y in [1, 2] do ${next('x')}`, `t = v${end}.${deep}`, 'u = if t then 1 else 2'), `${loop} ${first}`).toEqual([expect.stringContaining('6: "t" can be missing')]);
      }
    };
    // From the first step on, or only after some: then the type of the state tells that it isn't growth.
    found(`k = { bad: b, deep: ${nest('0')} }`, x => `{ bad: ${x}.bad, deep: ${nest('none')} }`);
    found(`k = { bad: b, a: none, c: 0, d: 0, deep: ${nest('0')} }`, x => `{ bad: ${x}.bad, a: ${x}.a, c: ${x}.a, d: ${x}.c, deep: ${nest(`${x}.d`)} }`);
    // Here only the step knows the type.
    found('k = b', x => `{ bad: ${x}.bad, a: none, c: ${x}.a, d: ${x}.c, deep: ${nest(`${x}.d + 1`)} }`);
    // And here the step knows the type of the part that `b` leaves unknown.
    found('k = { deep: b, a: none, c: 0, d: 0 }', x => `{ deep: ${nest(`${x}.d`)}, a: ${x}.a, c: ${x}.a, d: ${x}.c }`);
    // Only the first value knows it, as the whole step has no type.
    found(`k = { a: none, c: 0, d: 0, deep: ${nest('0')} }`, x => `fold s = b for i in [1] do { a: none, c: ${x}.a, d: ${x}.c, deep: ${nest(`${x}.d`)} }`);
    // Nothing knows it, but it is there after one step.
    for (const step of [`fold s = b for i in [1] do { deep: ${nest('z')} }`, 'h(x)']) {
      expect(messages(`fn h(r) r with { deep: ${nest('z')} }`, `v = fold x = b for y in [1, 2] do ${step}`, `t = v.${deep}`, 'u = if t then 1 else 2'), step).toEqual([expect.stringContaining('6: "t" can be missing')]);
    }
  });

  it('ends where only a step has an unknown part', () => {
    const step = (x: string) => `{ n: ${x}.n, a: if ${x}.n > 1 then c else scan t = b for j in [1] do { q: ${x}.a, p: z } }`;
    const lines = ['k = { n: 1, a: 1 }', 'c = fold x = b for i in [1] do { p: z }'];
    expect(messages(...lines, `v = fold s = k for i in [1, 2] do ${step('s')}`, 'u = if z then 1 else 2')).toEqual(['6: "z" can be missing, and a condition needs a number']);
    expect(createSession(document(...lines)).compileRows({ from: 'k', next: step('row'), cells: ['1'] }).problems).toEqual([]);
  });

  it('looks once at parts that a row shares', () => {
    const shared = (x: string) => 'd('.repeat(20) + x + ')'.repeat(20);
    const { problems } = createSession(document('fn d(r) { [{ a: r, b: r }] }')).compileRows({ from: `{ bad: b, c: 0, p: ${shared('0')} }`, next: `{ bad: row.bad, c: z, p: ${shared('row.c')} }`, cells: ['1'] });
    expect(problems).toEqual([]);
  });

  it('follows a part without a known type too, to some depth', () => {
    const step = (d: string) => `fold s = b for i in [1] do { a: z, c: x.a, d: ${d} }`;
    expect(messages(`v = fold x = b for y in [1, 2, 3] do ${step('{ p: { q: [x.c] } }')}`, 't = v.d.p.q[0]', 'u = if t then 1 else 2')).toEqual([expect.stringContaining('5: "t" can be missing')]);
  });

  it('ends when its steps give values of different kinds, and when each holds the state many times', () => {
    expect(messages('v = fold x = b for y in [1, 2] do { a: if y > 1 then { p: x.a, q: 1 } else x.b, b: z }', 'u = if z then 1 else 2')).toEqual(['4: "z" can be missing, and a condition needs a number']);
    expect(messages('v = fold x = b for y in [1, 2] do { a: x.c, b: x, c: [if y > 1 then z else x.b], d: x }', 'u = if z then 1 else 2')).toEqual(['4: "z" can be missing, and a condition needs a number']);
    const fields = Array.from({ length: 50 }, (_, i) => `f${i}: ${i % 3 ? `x.f${(i + 7) % 50}` : i % 2 ? 'x' : `{ p: x, q: [x.f${i + 1}] }`}`);
    expect(messages(`v = fold x = b for y in [1, 2] do { ${fields.join(', ')}, z: z }`, 'u = if z then 1 else 2')).toEqual(['4: "z" can be missing, and a condition needs a number']);
  });
});
