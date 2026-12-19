import { expect, it, vi } from 'vitest';
import { createSession, evaluate, inputMembers, MAX_ARRAY_INPUT_TOTAL, parse } from '../src/index.js';

it('agrees with fresh evaluation across seeded edits, rejected transactions and resets', () => {
  const p = parse([{ id: 'calc', text: `input lots = [] in array[..5] of {id:1..3, prices:array[2] of 0..9}
input revision = 0
total = revision + sum(for lot in lots do lot.id * sum(lot.prices))` }]);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  const initial = s.allInputValues();
  const notify = vi.fn();
  s.subscribe(notify);
  let seed = 578;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed * n / 2 ** 32);
  };
  const edit = '{revision:revision + 1, lots:event.value}';
  let revision = 0;
  for (let i = 0; i < 64; i++) {
    const value = Array.from({length: draw(6)}, () => ({ id: 1 + draw(3), prices: [draw(10), draw(10)] }));
    expect(s.apply(edit, { name: 'lots', value })).toBeUndefined();
    ++revision;
    const total = value.reduce((n, lot) => n + lot.id * (lot.prices[0]! + lot.prices[1]!), revision);
    const accepted = s.allInputValues();
    expect(accepted.get('lots')).toEqual(value);
    expect(s.get('total')).toEqual({ kind: 'value', value: total });
    expect(s.get('total')).toEqual(evaluate(p, accepted).get('total'));

    // Reject after computing a patch with another valid write, as well as at the event boundary.
    notify.mockClear();
    expect(s.apply(`{revision:0, lots:[{id:1, prices:[1,${10 + draw(100)}]}]}`)).toContain('prices[1]');
    const bad = [{id:1, prices:[0]}, {id:0, prices:[0,0]}, {id:2, prices:[-1,0]}][i % 3]!;
    expect(s.apply(edit, { name: 'lots', value: [...value, bad] })).toBeTruthy();
    expect(notify).not.toHaveBeenCalled();
    expect(s.allInputValues()).toEqual(accepted);
    expect(s.get('total')).toEqual({ kind: 'value', value: total });

    if (i % 8 === 7) {
      s.reset();
      revision = 0;
      expect(s.allInputValues()).toEqual(initial);
      expect(s.get('total')).toEqual(evaluate(p).get('total'));
    }
  }
});

it('counts nested members across inputs at the exact budget regardless of row shape', () => {
  const p = parse([{ id: 'calc', text: 'input grid = [[1]]\ninput rest = {xs: [1]}' }]);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  for (const rows of [8, 11, 25, 64]) {
    const cells = MAX_ARRAY_INPUT_TOTAL - rows - 1;
    const grid = Array.from({length: rows}, (_, i) =>
      Array.from({length: Math.floor(cells / rows) + Number(i < cells % rows)}, () => i));
    expect(inputMembers(grid)).toBe(MAX_ARRAY_INPUT_TOTAL - 1);
    expect(s.set('grid', grid)).toBeUndefined();
    expect(s.set('rest', {xs:[1,2]})).toContain(String(MAX_ARRAY_INPUT_TOTAL));
    expect(s.allInputValues().get('rest')).toEqual({xs:[1]});
    s.reset();
    expect(s.set('rest', {xs:[1,2]})).toBeUndefined();
    s.reset();
  }
});
