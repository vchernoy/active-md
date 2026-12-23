import { describe, expect, it, vi } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse } from '../src/index.js';

const source = [
  'input a = 2 in 0..100', 'input b = 5', 'input extras = [1] in 0..9',
  'twice = a * 2', 'total = twice + b + sum(extras)', 'ratio = 1 / (a - b)',
  'fn scenario(n) { next = n; {a: next, b: next * 10 + 7} }',
].join('\n');
function session(maxSteps = DEFAULT_LIMITS.maxSteps) {
  const program = parse([{ id: 'p', text: source }]);
  expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return createSession(program, { ...DEFAULT_LIMITS, maxSteps });
}

it('swaps once against the latest values and reports only final changes', () => {
  const s = session();
  expect(s.checkApply('{a:b, b:a}')).toBeUndefined();
  s.set('b', 3);
  const snapshots: unknown[] = [];
  s.subscribe(changed => snapshots.push([changed, s.get('ratio')]));
  expect(s.apply('{a:b, b:a}')).toBeUndefined();
  expect(snapshots).toEqual([[new Set(['a', 'b', 'twice', 'ratio', 'total']), { kind: 'value', value: 1 }]]);
  expect(s.apply('scenario(5)')).toBeUndefined();
  expect(s.inputValues()).toEqual(new Map([['a', 5], ['b', 57]]));
  s.apply('scenario(5)');
  expect(snapshots).toHaveLength(2);
  expect(s.apply('{b:a}')).toBeUndefined();
  expect(s.get('ratio')?.kind).toBe('error');
});

it('uses committed definitions and exposes the proposed edit only through event.value', () => {
  const s = session();
  const notify = vi.fn();
  s.subscribe(notify);
  expect(s.apply('{b:total + event.value, extras:[2,1]}', { name: 'a', value: 4 }, () => {
    expect(s.inputValues().get('a')).toBe(2);
    return undefined;
  })).toBeUndefined();
  expect(s.inputValues().get('b')).toBe(14);
  expect(s.allInputValues().get('extras')).toEqual([2, 1]);
  expect(s.apply('{b:total + sum(event.value)}', { name: 'extras', value: [5, 3] })).toBeUndefined();
  expect(s.inputValues().get('b')).toBe(33);
  expect(s.apply('{extras:[]}')).toBeUndefined();
  expect(notify).toHaveBeenCalledTimes(3);
});

it.each(['1', '{unknown:1}', '{total:1}', '{a:1,a:2}', '{b:[1]}', '{extras:2}', '{extras:[{n:1}]}', '{a:{n:2}}'])('rejects %s before execution', text => {
  const s = session();
  expect(s.checkApply(text)).toBeTruthy();
  expect(s.apply(text)).toBeTruthy();
});

it('rejects unbound events and protected destinations without evaluating a formula', () => {
  const s = session();
  expect(s.checkApply('{a:event.value}')).toContain('only for an input edit');
  expect(s.checkApply('scenario(1)', undefined, new Set(['b']))).toContain('protected');
  expect(s.checkApply('{a:1 / 0}')).toBeUndefined();
});

it('rolls back source, destinations and derived state when any field fails', () => {
  const s = session();
  const before = s.allInputValues();
  const notify = vi.fn();
  s.subscribe(notify);
  const edit = { name: 'b', value: 12 };
  for (const expr of ['{a:1, extras:[1,11]}', '{a:101}', '{a:1 / (event.value - 12)}', '{b:1 / 0}', '{a:1, extras:[10]}']) {
    expect(s.apply(expr, edit)).toBeTruthy();
  }
  expect(s.apply('{a:1}', edit, name => name === 'a' ? 'choice' : undefined)).toContain('choice');
  expect(s.apply(undefined, edit, () => 'blocked')).toBe('blocked');
  expect(notify).not.toHaveBeenCalled();
  expect(s.allInputValues()).toEqual(before);
  expect(s.get('total')).toEqual({ kind: 'value', value: 10 });
});

it('keeps lazy branches dormant and enforces an action-wide budget', () => {
  const s = session(20);
  expect(s.apply('{b:if a > 0 then twice + event.value else 1 / 0}', { name: 'a', value: 4 })).toBeUndefined();
  expect(s.inputValues().get('b')).toBe(8);
  expect(s.apply('{a:3,b:sum(range(1,100))}')).toContain('too many steps');
  expect(s.inputValues().get('a')).toBe(4);
});

it('rejects reentrant actions and performs edit-only commits once', () => {
  const s = session();
  const notify = vi.fn(() => expect(s.apply('{b:99}')).toContain('in progress'));
  s.subscribe(notify);
  expect(s.apply(undefined, { name: 'a', value: 4 })).toBeUndefined();
  expect(notify).toHaveBeenCalledTimes(1);
});

it('checks array capacity against the final snapshot and keeps rejected selections intact', () => {
  const s = createSession(parse([{ id: 'p', text: Array.from({ length: 9 }, (_, i) => 'input x' + i + ' = []').join('\n') }]));
  const full = Array.from({ length: 250 }, (_, i) => i + 1);
  for (let i = 0; i < 8; i++) expect(s.set('x' + i, full)).toBeUndefined();
  expect(s.apply('{x8:[1]}')).toContain('2000');
  expect(s.apply('{x8:x0, x0:[]}')).toBeUndefined();
  expect(s.allInputValues().get('x8')).toEqual(full);
  expect(s.allInputValues().get('x0')).toEqual([]);
});

it('passes event.value explicitly to functions and lets returned fields replace the edit', () => {
  const s = session();
  const notify = vi.fn();
  s.subscribe(notify);
  expect(s.apply('scenario(event.value + a)', { name: 'a', value: 3 })).toBeUndefined();
  expect(s.inputValues()).toEqual(new Map([['a', 5], ['b', 57]]));
  expect(notify).toHaveBeenCalledTimes(1);
  expect(s.apply('{a:1}', { name: 'a', value: -1 })).toBeTruthy();
  expect(s.apply('{a:101}', { name: 'a', value: 1 })).toBeTruthy();
  expect(s.apply('{a:2}', { name: 'a', value: 1 }, (_, n) => n === 1 ? 'blocked' : undefined)).toBe('blocked');
  expect(notify).toHaveBeenCalledTimes(1);
});

it('rejects ambiguous event references and never exposes the event to buttons', () => {
  const s = createSession(parse([{ id: 'p', text: 'input a = 1\nevent = {value: 3}' }]));
  expect(s.checkApply('{a:event.value}', 'a')).toContain('conflicts');
  expect(s.apply('{a:event.value}')).toBeTruthy();
  expect(s.apply('{a:a+1}', { name: 'a', value: 5 })).toBeUndefined();
  expect(s.inputValues().get('a')).toBe(2);
});

it('passes the ordered edit and stages only its final replacement', () => {
  const s = session();
  expect(s.apply('{extras:[4], b:event.value[0]}', { name: 'extras', value: [3, 2] })).toBeUndefined();
  expect(s.allInputValues().get('extras')).toEqual([4]);
  expect(s.inputValues().get('b')).toBe(3);
});

it('evaluates require before apply with the proposed event and committed inputs', () => {
  const s = session(), changed = vi.fn();
  s.subscribe(changed);
  const guard = { require: 'event.value > a', message: 'Increase the amount.' };
  const before = s.allInputValues();
  const action = '{b: 10 / (event.value - 1), extras: [event.value, a]}';
  expect(s.apply(action, { name: 'a', value: 1 }, undefined, guard)).toBe(guard.message);
  expect(s.allInputValues()).toEqual(before);
  expect(changed).not.toHaveBeenCalled();
  expect(s.apply(action, { name: 'a', value: 3 }, undefined, guard)).toBeUndefined();
  expect(s.allInputValues()).toEqual(new Map<string, number | number[]>([['a', 3], ['b', 5], ['extras', [3, 2]]]));
  expect(changed).toHaveBeenCalledTimes(1);
});

it('fails closed on malformed guards and reports evaluation errors separately from a false condition', () => {
  const s = session(), before = s.allInputValues();
  const apply = (require: string) => s.apply('{a:3}', undefined, undefined, { require, message: 'Try again' });
  expect(apply('event.value')).toContain('only for an input edit');
  expect(apply('[1]')).toContain('require');
  expect(apply('1 / (2 - a)')).toMatch(/zero/i);
  expect(s.apply(undefined, { name: 'a', value: 3 }, undefined, { require: '0', message: 'Denied' })).toContain('needs an apply');
  expect(s.allInputValues()).toEqual(before);
  expect(apply('-1')).toBeUndefined();
});

it('charges the guard to the same step budget as the action', () => {
  const action = '{b:sum(range(1, 20))}';
  const guard = { require: 'sum(range(1, 20))', message: 'Denied' };
  const s = session(75);
  expect(s.apply(action, undefined, undefined, guard)).toContain('too many steps');
  expect(s.get('b')).toEqual({ kind: 'value', value: 5 });
  expect(s.apply(action)).toBeUndefined();
});

it('does not call a target whose declaration failed "not an input" (#603)', () => {
  const s = createSession(parse([{ id: 'calc', text: 'input a = 0\ninput t = 7 in 1..5\nk = 1' }]));
  // The declaration's own error is already reported; a read of t says the same.
  expect(s.checkApply('{t: 2}')).toBe('depends on an error in t');
  expect(s.checkApply('{t: event.value}', 'a')).toBe('depends on an error in t');
  expect(s.checkApply('{k: 2}')).toBe('"k" is not an input');
  expect(s.checkApply('{zz: 2}')).toBe('"zz" is not an input');
});

describe('constant fields are checked at render (#563)', () => {
  const presets = () => {
    const program = parse([{ id: 'p', text: [
      'input years = 30 in 1..60', 'input rate = 5 in 0..1000', 'input free = 1', 'input live = 2 in 0..100',
      'input picks = [1] in 0..9', 'input code = "AB" in string[2]',
      'input lots = [] in array[..2] of {qty: 0..}',
      'long = 70', 'longer = long + 5', 'base = [3, 12]', 'after = live + 70', 'fn preset(n) { {years: n, rate: 4} }', 'fn mixed(n) { {rate: live, years: n} }',
    ].join('\n') }]);
    expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    return createSession(program);
  };

  it.each([
    ['{years: 70}', 'years: enter a number from 1 to 60'],
    ['{years: 35 * 2}', 'years: enter a number from 1 to 60'],
    ['{years: long}', 'years: enter a number from 1 to 60'],
    ['{years: longer}', 'years: enter a number from 1 to 60'],
    ['{picks: base}', 'picks: choose values from 0 to 9'],
    ['preset(70)', 'years: enter a number from 1 to 60'],
    ['preset(30) with {years: 0}', 'years: enter a number from 1 to 60'],
    ['{live: years, years: 70}', 'years: enter a number from 1 to 60'],
    ['mixed(70)', 'years: enter a number from 1 to 60'],
    ['{picks: [3, 12]}', 'picks: choose values from 0 to 9'],
  ])('%s', (text, message) => {
    expect(presets().checkApply(text)).toBe(message);
  });

  it.each(['{code: "ABC"}', '{lots: [{qty: 1}, {qty: 2}, {qty: 3}]}', '{lots: [{qty: -1}]}'])('%s breaks a declared constraint', text => {
    expect(presets().checkApply(text)).toMatch(/^(lots: )?"(code|lots)/);
  });

  it.each(['{years: 60}', 'preset(1)', '{free: 1e9}', '{picks: []}', '{years: live}', '{years: after}', '{years: 70 + live}', 'preset(live)', '{years: 1 / 0}',
    '{years: if live > 1 then 70 else 30}'])('%s passes, or waits for the click', text => {
    expect(presets().checkApply(text)).toBeUndefined();
  });

  it('still rejects a live value when the action runs, and leaves the state alone', () => {
    const s = presets();
    expect(s.apply('{rate: 9, years: live + 70}')).toBe('years: enter a number from 1 to 60');
    expect(s.inputValues().get('rate')).toBe(5);
  });

  it('checks the edit case too, with event.value unknown', () => {
    const s = presets();
    expect(s.checkApply('{years: event.value}', 'live')).toBeUndefined();
    expect(s.checkApply('{years: 70, rate: event.value}', 'live')).toBe('years: enter a number from 1 to 60');
  });

  it('shares one small step budget over the fields of an action', () => {
    const s = presets();
    // The first field uses the budget up, so the second waits for the click rather than costing more.
    expect(s.checkApply('{rate: sum(for i in range(1, 9000) do i * 2), years: 70}')).toBeUndefined();
  });
});

describe('the input a problem is about (#671)', () => {
  it.each([
    ['input p = {t: "abc"} in {t: string[1..5]}', '{t: "abcdef"}', '"p.t" has string length 6, expected 1..5'],
    ['input p = {t: {u: 1}} in {t: {u: 0..2}}', '{t: {u: 7}}', '"p.t.u" is outside 0..2'],
    ['input p = [{t: "abc"}] in array[..2] of {t: string[1..5]}', '[{t: "abcdef"}]', '"p[0].t" has string length 6, expected 1..5'],
    ['input p = [1] in array[..2] of 0..5', '[9]', '"p[0]" is outside 0..5'],
    ['input p = "a" in ["a", "b"]', '"c"', '"p" is outside its string domain'],
    // These problems don't name the input.
    ['input p = 1 in 0..5', '9', 'p: enter a number from 0 to 5'],
    ['input p = [1] in 0..5', '[9]', 'p: choose values from 0 to 5'],
  ])('is named once: %s', (input, value, problem) => {
    const s = createSession(parse([{ id: 'p', text: `${input}\ninput on = 1` }]));
    expect(s.program.diagnostics).toEqual([]);
    expect(s.checkApply(`{p: ${value}}`)).toBe(problem);
    // A value that depends on an input is checked at the click.
    const live = `{p: if on then ${value} else p}`;
    expect(s.checkApply(live)).toBeUndefined();
    expect(s.apply(live)).toBe(problem);
  });

  it('is named before a problem of the host, unless that names it', () => {
    const s = createSession(parse([{ id: 'p', text: 'input p = 1\ninput p2 = 1' }]));
    expect(s.apply('{p: 2}', undefined, () => 'not now')).toBe('p: not now');
    expect(s.apply('{p: 2}', undefined, () => '"p2" is locked')).toBe('p: "p2" is locked');
    expect(s.apply('{p: 2}', undefined, () => '"p" is locked')).toBe('"p" is locked');
  });
});
