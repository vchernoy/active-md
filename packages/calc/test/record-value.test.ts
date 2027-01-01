import { describe, expect, it } from 'vitest';
import { builtField, recordFromFields } from '../src/record-value.js';
import type { ArrayCell, Expr, FieldType, Shape, Span } from '../src/types.js';

const span: Span = { block: 'b', start: 2, end: 6, line: 1, column: 3 };
const shape: Shape = new Map<string, FieldType>([['id', 'number'], ['owner', new Map([['age', 'number']])], ['rates', 'array'], ['old', 'array']]);
const cell: ArrayCell = {};

describe('a document record as a value', () => {
  it('reads each field by its document name, and an array field through its cell', () => {
    const e = recordFromFields('acct', shape, span, name => (name === 'acct.rates' ? cell : undefined));
    const ref = (name: string): Expr => ({ kind: 'ref', name, span });
    const field = (name: string, expr: Expr) => ({ name, nameSpan: span, expr });
    expect(e).toEqual({ kind: 'record', span, fields: [
      field('id', ref('acct.id')),
      field('owner', { kind: 'record', span, fields: [field('age', ref('acct.owner.age'))] }),
      field('rates', { kind: 'arrayRef', name: 'acct.rates', cell, span }),
      // An array with an error has no cell.
      field('old', ref('acct.old')),
    ] });
    expect(builtField(e, 'id')).toEqual(ref('acct.id'));
    expect(builtField(builtField(e, 'owner')!, 'age')).toEqual(ref('acct.owner.age'));
  });

  it('leaves a record that the author wrote alone', () => {
    const written: Expr = { kind: 'record', span, fields: [{ name: 'a', nameSpan: span, expr: { kind: 'num', value: 1, span } }] };
    expect(builtField(written, 'a')).toBeUndefined();
    expect(builtField({ kind: 'ref', name: 'acct', span }, 'id')).toBeUndefined();
  });
});
