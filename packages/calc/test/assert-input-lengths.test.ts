import { expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

const program = (text: string) => parse([{ id: 'calc', text }]);

it('proves declared lengths including empty, nested and record-valued inputs', () => {
  const p = program(`input pairs = [{x:1}, {x:2}] in array[2] of {x:number}
input zeroes = [] in array[0] of number
input grid = [[]] in array[1..4] of array of number
input r = {xs:[]} in {xs:array[..10] of number}
assert len(pairs) == 2
assert len(zeroes) == 0
assert len(grid) >= 1 and 4 >= len(grid)
assert len(r.xs) <= 10
assert 0 <= len(r.xs)`);
  expect(p.diagnostics).toEqual([]);
});

it('distinguishes impossible from input-dependent assertions', () => {
  const p = program(`input xs = [2] in array[1..3] of number
input ys = [2] in array[1] of number
assert len(xs) > 3
assert len(ys) == 2
assert len(xs) == 1`);
  expect(p.diagnostics.map(d => d.message)).toEqual([
    'assertion failed',
    'assertion failed (the left side is 1, the right side is 2)',
    'assert needs a constant expression; this one depends on input "xs"',
  ]);
});

it('does not give a parameter the length of a same-named input', () => {
  const p = program(`input xs = [2] in array[1] of number
fn count(xs) len(xs)
input ys = [2,3]
n = count(ys)`);
  expect(p.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const s = createSession(p);
  expect(s.get('n')).toEqual({ kind: 'value', value: 2 });
  expect(s.set('ys', [])).toBeUndefined();
  expect(s.get('n')).toEqual({ kind: 'value', value: 0 });
});

it('never hides an element failure behind a known length', () => {
  const p = program(`input xs = [1] in array[1] of number
n = len(for x in xs do 1 / x)`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.get('n')).toEqual({ kind: 'value', value: 1 });
  expect(s.set('xs', [0])).toBeUndefined();
  expect(s.get('n')).toMatchObject({ kind: 'error', message: 'division by zero' });
});
