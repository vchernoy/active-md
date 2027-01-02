import { expect, it } from 'vitest';
import { cutUnknown } from '../src/missing-open.js';
import { MISSING, type Missing } from '../src/missing-values.js';
import { markUnknown, type Type } from '../src/shapes.js';
import type { FieldType, Shape } from '../src/types.js';
import { brief, parts } from './missing-parts.js';

const { values } = parts(100_000);
const rec = (fields: Record<string, Missing>) => values.recordOf(new Map(Object.entries(fields)));
const arr = values.arrayOf.bind(values);
/** A record type; the fields in `unknown` have none. */
function shape(fields: Record<string, FieldType>, ...unknown: string[]): Shape {
  const made: Shape = new Map(Object.entries(fields));
  for (const name of unknown) markUnknown(made, name);
  return made;
}
const cut = (v: Missing, type: Type, depth: number) => brief(cutUnknown(v, type, depth, values));

it('cuts the parts of a value whose type is unknown, and keeps the others however deep they are', () => {
  const deep = arr(arr(arr(MISSING))), v = rec({ a: deep, b: deep });
  expect(cut(v, 'unknown', 2)).toBe('-');
  expect(cut(v, shape({ a: { of: { of: 'array' } }, b: { of: { of: 'array' } } }, 'b'), 2)).toBe('{ a: [[[?]]] }');
  expect(cut(v, shape({ a: { of: { of: 'array' } }, b: { of: { of: 'array' } } }, 'b'), 3)).toBe('{ a: [[[?]]], b: [[[?]]] }');
  // Each unknown part has the whole depth, wherever it starts: here in the records of an array, and in an open array.
  const inner = shape({ c: 'number', d: 'number' }, 'd');
  expect(cut(arr(rec({ c: MISSING, d: rec({ x: MISSING, y: deep }) })), { rows: inner }, 1)).toBe('[{ c: ?, d: { x: ? } }]');
  expect(cut(rec({ a: arr(rec({ x: MISSING, y: deep })) }), shape({ a: 'empty' }), 1)).toBe('{ a: [{ x: ? }] }');
});

it('takes a value of another type for an unknown one', () => {
  const deep = arr(arr(MISSING));
  for (const type of ['number', 'string', shape({ a: 'number' })] as const) expect(cut(deep, type, 1)).toBe('-');
  expect(cut(rec({ a: deep, b: MISSING, other: deep }), shape({ a: 'number', b: 'number' }), 1)).toBe('{ b: ? }');
  expect(cut(rec({ a: deep }), { of: 'array' }, 1)).toBe('-');
});

it('gives the value itself when nothing is too deep', () => {
  const v = rec({ a: arr(MISSING) });
  expect(cutUnknown(v, 'unknown', 2, values)).toBe(v);
  expect(cutUnknown(MISSING, 'unknown', 0, values)).toBe(MISSING);
});
