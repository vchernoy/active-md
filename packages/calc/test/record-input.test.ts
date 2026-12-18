import { expect, it, vi } from 'vitest';
import { arrayInputsRead, checkInputValue, createSession, DEFAULT_LIMITS, evaluate, parse, structuredInputsRead, type InputRecord, type InputValue } from '../src/index.js';

const source = [
  'base = 3',
  'input p = {x: base - 1, pos: {y: 4}}',
  'input n = 1 in 0..10',
  'fn total(q) q.x + q.pos.y',
  'sumP = total(p)',
  'other = p.x * n',
].join('\n');
const program = (text = source) => parse([{ id: 'a', text }]);

it('reads a record by name, replaces the entire record and invalidates only changed leaves', () => {
  const p = program();
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.get('p')).toEqual({ kind: 'record', fields: ['x', 'pos'] });
  expect(s.get('p.pos')).toEqual({ kind: 'record', fields: ['y'] });
  expect(s.get('p.pos.y')).toEqual({ kind: 'value', value: 4 });
  expect(s.inputValues()).toEqual(new Map([['n', 1]]));
  expect(s.allInputValues().get('p')).toEqual({ x: 2, pos: { y: 4 } });
  expect(s.compile('p.x').constant).toBeUndefined();
  const notify = vi.fn();
  s.subscribe(notify);
  const input = { pos: { y: 10 }, x: 2 };
  expect(s.set('p', input)).toBeUndefined();
  expect(s.set('p', input)).toBeUndefined();
  input.pos.y = 200;
  const snapshot = s.allInputValues().get('p') as InputRecord;
  expect(Object.isFrozen(snapshot)).toBe(true);
  expect(Object.isFrozen(snapshot.pos)).toBe(true);
  expect(snapshot).toEqual({ x: 2, pos: { y: 10 } });
  expect(s.get('sumP')).toEqual({ kind: 'value', value: 12 });
  expect(notify).toHaveBeenCalledExactlyOnceWith(new Set(['p', 'p.pos.y', 'sumP']));
  expect(evaluate(p, s.allInputValues()).get('sumP')).toEqual(s.get('sumP'));
  s.reset();
  expect(s.get('sumP')).toEqual({ kind: 'value', value: 6 });
  expect(notify).toHaveBeenCalledTimes(2);
});

it('enforces shape, rejects partial updates and ignores invalid whole overrides in evaluate', () => {
  const p = program(), s = createSession(p);
  const notify = vi.fn(), getter = vi.fn();
  s.subscribe(notify);
  const inputs: InputValue[] = [2, [1], { x: 1 }, { x: 4, pos: 3 }, { x: 1, pos: { y: Infinity } },
    { x: 1, pos: { y: 6, z: 7 } }, Object.defineProperty({ x: 7 }, 'pos', { get: getter })];
  for (const value of inputs) {
    expect(checkInputValue(p, 'p', value)).toBeTruthy();
    expect(s.set('p', value)).toBeTruthy();
    expect(evaluate(p, new Map([['p', value]])).get('sumP')).toEqual({ kind: 'value', value: 6 });
  }
  expect(s.set('n', { x: 2 })).toBe('"n" takes a number, not a record');
  expect(s.set('p.x', 7)).toContain('not an input');
  expect(evaluate(p, new Map([['p.x', 7]])).get('p.x')).toEqual({ kind: 'value', value: 2 });
  expect(notify).not.toHaveBeenCalled();
  expect(getter).not.toHaveBeenCalled();
});

it('type-checks apply and commits the proposed edit and other fields as one change', () => {
  const s = createSession(program()), notify = vi.fn();
  s.subscribe(notify);
  for (const expr of ['{p:1}', '{p:{x:2}}', '{p:{x:1, pos:2}}', '{p:p with new {z:5}}']) {
    expect(s.checkApply(expr)).toMatch(/record/);
    expect(s.apply(expr)).toMatch(/record/);
  }
  expect(s.apply('{p:p with {x:9}, n:12}')).toContain('from 0 to 10');
  expect(notify).not.toHaveBeenCalled();
  expect(s.apply('{p:event.value with {x:p.x + 1}, n:sumP}', { name: 'p', value: { x: 9, pos: { y: 8 } } })).toBeUndefined();
  expect(s.allInputValues().get('p')).toEqual({ x: 3, pos: { y: 8 } });
  expect(s.inputValues().get('n')).toBe(6);
  expect(s.get('sumP')).toEqual({ kind: 'value', value: 11 });
  expect(notify).toHaveBeenCalledTimes(1);
});

it('keeps record reads out of numeric-only quiz snapshots', () => {
  const p = program();
  expect(structuredInputsRead(p, ['sumP'])).toEqual(['p']);
  expect(arrayInputsRead(p, ['sumP'])).toEqual([]);
  expect(structuredInputsRead(p, ['n'])).toEqual([]);
});

it.each([
  ['input p = {x: 1 / 0}', '1 / 0', /division by zero/],
  ['input n = 1\ninput p = {x: n + 2}', 'n + 2', /depends on input/],
  ['input p = {x: [1]}', '[1]', /must be a number or a record/],
  ['input p = {x: 1} in 0..2', '0..2', /range cannot/],
] as const)('reports invalid record metadata at its source in %s', (text, token, message) => {
  const p = program(text);
  expect(p.diagnostics).toEqual([expect.objectContaining({ severity: 'error', message: expect.stringMatching(message), span: expect.objectContaining({ start: text.indexOf(token) }) })]);
  expect(p.recordInputs).toBeUndefined();
});

it('includes lowered fields in the definition limit', () => {
  const p = parse([{ id: 'a', text: 'input p = {x: 1, y: 2}' }], { ...DEFAULT_LIMITS, maxDefinitions: 2 });
  expect(p.diagnostics[0]?.message).toContain('too many definitions');
});
