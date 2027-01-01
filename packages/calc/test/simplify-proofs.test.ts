import { describe, expect, it } from 'vitest';
import { compareRanges, provenComparison, provenLength } from '../src/simplify-proofs.js';
import type { Fact } from '../src/simplify-facts.js';
import type { Expr, ExprOf, Span } from '../src/types.js';

const span: Span = { block: 'b', start: 0, end: 0, line: 1, column: 1 };
const num = (value: number): Expr => ({ kind: 'num', value, span });
const ref = (name: string): Expr => ({ kind: 'ref', name, span });
const len = (of: Expr): ExprOf<'call'> => ({ kind: 'call', fn: 'len', args: [of], span });
const input = (name: string): Expr => ({ kind: 'arrayRef', name, cell: {}, span });
const range = (min: number, max: number) => ({ min, max });
const operators = ['>', '>=', '<', '<=', '==', '!='] as const;

describe('comparing ranges', () => {
  it('agrees with every pair of values in them, and is undefined only when they disagree', () => {
    const holds = { '>': (a: number, b: number) => a > b, '>=': (a: number, b: number) => a >= b, '<': (a: number, b: number) => a < b, '<=': (a: number, b: number) => a <= b, '==': (a: number, b: number) => a === b, '!=': (a: number, b: number) => a !== b };
    const ranges = [0, 1, 2, 3].flatMap(min => [0, 1, 2, 3].filter(max => max >= min).map(max => range(min, max)));
    const values = ({ min, max }: { min: number; max: number }) => [0, 1, 2, 3].filter(v => v >= min && v <= max);
    for (const op of operators) for (const a of ranges) for (const b of ranges) {
      const results = new Set(values(a).flatMap(x => values(b).map(y => holds[op](x, y))));
      expect(compareRanges(op, a, b), `${op} ${JSON.stringify([a, b])}`).toBe(results.size === 1 ? [...results][0] : undefined);
    }
  });

  it('says nothing of other operators', () => {
    expect([compareRanges('+', range(0, 1), range(5, 6)), compareRanges('and', range(0, 0), range(0, 0))]).toEqual([undefined, undefined]);
  });
});

describe('a comparison with an input', () => {
  const known = new Map<string, Fact>([['k', { range: range(0, 9) }], ['v', { value: 3 }], ['xs', { size: range(1, 4) }]]);
  const none = new Map();

  it('uses the range of its name and the size of an array input', () => {
    expect(provenComparison('>', num(10), ref('k'), known, none)).toBe(true);
    expect(provenComparison('>', ref('k'), num(5), known, none)).toBeUndefined();
    expect(provenComparison('<=', len(input('xs')), num(4), known, none)).toBe(true);
    expect(provenComparison('==', len(ref('xs')), num(0), known, none)).toBe(false);
  });

  it('proves nothing of a name without a range, a local of the same name, or arithmetic', () => {
    for (const e of [ref('v'), ref('other'), { kind: 'neg', arg: ref('k'), span } as Expr]) expect(provenComparison('<', e, num(100), known, none)).toBeUndefined();
    expect(provenComparison('<', ref('k'), num(100), known, new Map([['k', null]]))).toBeUndefined();
    expect(provenComparison('<', len(ref('xs')), num(100), known, new Map([['xs', null]]))).toBeUndefined();
  });
});

describe('the length of an array', () => {
  const names = new Map([['xs', { kind: 'array', span, index: -1 }]] as const);
  const length = (of: Expr, size?: { min: number; max: number }) => provenLength(len(of), new Map<string, Fact>([['k', { range: range(0, 9) }], ...(size ? [['xs', { size }] as const] : [])]), names, new Map());

  it('is known for a list of live elements and for an input of one size', () => {
    expect(length({ kind: 'array', items: [ref('k'), num(1)], span })).toBe(2);
    expect(length(input('xs'), range(3, 3))).toBe(3);
  });

  it('is unknown for an input of several sizes, and for an array that can fail', () => {
    expect(length(input('xs'), range(1, 3))).toBeUndefined();
    expect(length({ kind: 'array', items: [{ kind: 'call', fn: 'sqrt', args: [ref('k')], span }], span })).toBeUndefined();
  });
});
