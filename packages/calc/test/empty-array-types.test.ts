import { describe, expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

const total = 'fn total(xs) sum(for x in xs do x.a)';
function session(text: string) {
  const p = parse([{ id: 'empty-types', text }]);
  expect(p.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return createSession(p);
}
const zero = { kind: 'value', value: 0 };

describe('unresolved empty-array element types', () => {
  it('survives document aliases and block-local aliases', () => {
    expect(session(`empty = []\nalias = empty\n${total}\nv = total(alias)`).get('v')).toEqual(zero);
    expect(session(`${total}\nv = { empty = []; alias = empty; total(alias) }`).get('v')).toEqual(zero);
    expect(session(`${total}\nv = total({ empty = []; empty })`).get('v')).toEqual(zero);
  });

  it('survives generic identity results and wrappers', () => {
    expect(session(`fn id(x) x\nfn forward(xs) id(xs)\n${total}\nv = total(forward([]))`).get('v')).toEqual(zero);
    expect(session(`fn id(x) x\nempty = id([])\n${total}\nv = total(empty)`).get('v')).toEqual(zero);
  });

  it('fits record-array conditional branches, including an empty conditional result', () => {
    const s = session(`input c = 1 in 0..1\nempty = []\nrows = if c then [{a: 1}] else empty\nv = len(rows)`);
    expect(s.get('v')).toEqual({ kind: 'value', value: 1 });
    s.set('c', 0);
    expect(s.get('v')).toEqual(zero);
    expect(s.get('rows')).toEqual({ kind: 'array', element: 'record', items: [] });
    expect(session(`input c = 1 in 0..1\nempty = if c then [] else []\n${total}\nv = total(empty)`).get('v')).toEqual(zero);
  });

  it('keeps the type when compiling a later binding or reading a document name in a function', () => {
    const s = session(`empty = []\n${total}`);
    const binding = s.compile('total(empty)');
    expect(binding.diagnostics).toEqual([]);
    expect(binding.evaluate()).toEqual(zero);
    expect(s.get('empty')).toEqual({ kind: 'array', items: [] });
    expect(session(`empty = []\n${total}\nfn use() total(empty)\nv = use()`).get('v')).toEqual(zero);
  });

  it('preserves evaluation errors and permits independent numeric and record uses', () => {
    expect(session(`empty = []\n${total}\nv = sum(empty) + total(empty)`).get('v')).toEqual(zero);
    const s = session(`input d = 0 in 0..1\nempty = if 1 / d then [] else []\n${total}\nv = total(empty)`);
    expect(s.get('v')).toMatchObject({ kind: 'error', message: 'division by zero' });
    s.set('d', 1);
    expect(s.get('v')).toEqual(zero);
  });

  it('fits record equality and membership through aliases and calls', () => {
    const s = session('empty = []\nfn id(x) x\na = {a: 1} in empty\nb = {a: 1} not in id(empty)\nc = [{a: 1}] == id(empty)');
    expect(s.get('a')).toEqual(zero);
    expect(s.get('b')).toEqual({ kind: 'value', value: 1 });
    expect(s.get('c')).toEqual(zero);
  });

  it.each(['nums = for n in [] do 1', 'input nums = []', 'nums = for n in [] do n + 1'])(
    'does not make a typed numeric empty array polymorphic: %s', declaration => {
      const p = parse([{ id: 'empty-types', text: `${declaration}\n${total}\nv = total(nums)` }]);
      expect(p.diagnostics.filter(d => d.severity === 'error')).toMatchObject([
        { message: expect.stringContaining('array of numbers'), span: { line: 3, column: 11 } },
      ]);
    },
  );

  it('keeps a numeric element constraint in a generic function result', () => {
    const p = parse([{ id: 'empty-types', text: `fn numbers(xs) for n in xs do 1\n${total}\nv = total(numbers([]))` }]);
    expect(p.diagnostics.filter(d => d.severity === 'error')).toMatchObject([
      { message: expect.stringContaining('array of numbers'), span: { line: 3, column: 11 } },
    ]);
  });

  it('retains a known record element shape when the current array is empty', () => {
    const p = parse([{ id: 'empty-types', text: 'input c = 0 in 0..1\nrows = if c then [{a: 1}] else []\nfn total(xs) sum(for r in xs do r.b)\nv = total(rows)' }]);
    expect(p.diagnostics.filter(d => d.severity === 'error')).toMatchObject([
      { message: expect.stringContaining('array of records { a }'), span: { line: 4, column: 11 } },
    ]);
  });
});
