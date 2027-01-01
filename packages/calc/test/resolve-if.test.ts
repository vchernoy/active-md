import { describe, expect, it } from 'vitest';
import { resolveIf } from '../src/resolve-if.js';
import { ofType, typeOf } from '../src/resolved.js';
import type { Type } from '../src/shapes.js';
import type { Expr } from '../src/types.js';
import { at, none, num, ref, resolving, shape } from './resolving.js';

const a = shape({ x: 'number' }), b = shape({ y: 'number' });
type If = Extract<Expr, { kind: 'if' }>;
/** An `if` whose branches have these types: `c0` at 0, its value at 1, and so on. */
const branches = (...types: Type[]): { e: If; types: Type[] } => {
  const all = types.flatMap<Type>((t, i) => (i < types.length - 1 ? ['number', t] : [t]));
  return { e: { kind: 'if', args: all.map((_, i) => ref(`v${i}`, i)), span: at(99) }, types: all };
};
function check({ e, types }: { e: If; types: Type[] }) {
  const { report, messages } = resolving();
  const result = resolveIf(e, e.args.map((arg, i) => ofType(types[i]!, arg)), report);
  return { type: typeOf(result), result, messages: messages() };
}

describe('the type of an if', () => {
  it('is the one type of its branches; a branch with an error takes the others’', () => {
    expect(check(branches('number', 'unknown')).type).toBe('number');
    expect(check(branches('string', 'unknown', 'string')).type).toBe('string');
    expect(check(branches('unknown', 'unknown')).type).toBe('unknown');
    expect(check(branches('empty', 'unknown', { rows: a })).type).toEqual({ rows: a });
    const r = check(branches(shape({ xs: 'empty' }), 'unknown', shape({ xs: 'array' })));
    expect(r.type).toEqual(shape({ xs: 'array' }));
    expect(r.result).toMatchObject({ form: { k: 'if', conds: [ref('v0', 0), ref('v2', 2)], values: [{ expr: ref('v1', 1) }, { expr: ref('v3', 3) }, { expr: ref('v4', 4) }] } });
  });

  it('is unknown after one message when the branches differ', () => {
    const problem = (...types: Type[]) => { const r = check(branches(...types)); expect(r.result).toEqual({ t: 'unknown', expr: num(0, 99) }); return r.messages; };
    expect(problem('string', 'number')).toEqual(['99: a string branch of if requires strings in all branches']);
    expect(problem('string', 'array')).toEqual(['99: a string branch of if requires strings in all branches']);
    expect(problem('array', a)).toEqual(['99: the branches of if must all be arrays, all numbers, or all records with the same fields']);
    expect(problem('array', 'empty', 'strings')).toEqual(['4: the branches of if give arrays of different element types: numbers and strings']);
    expect(problem(a, 'number')).toEqual(['99: the branches of if must all be records with the same fields, or all numbers']);
    expect(problem(a, b)).toEqual(['2: the branches of if give records with different fields: { x } and { y }; only one has "x"']);
  });

  it('names the branch that gives none beside another type', () => {
    const { e, types } = branches('number', 'string');
    expect(check({ e: { ...e, args: [num(1), none(7), ref('v2', 2)] }, types }).messages).toEqual(['7: none stands for a missing number, so it can\'t take the place of a string']);
    const last = branches(a, 'number');
    expect(check({ e: { ...last.e, args: [num(1), ref('r', 1), none(8)] }, types: last.types }).messages).toEqual(['8: none stands for a missing number, so it can\'t take the place of a record { x }']);
  });

  it('reports conditions that aren’t numbers first', () => {
    const { e } = branches('number', 'string');
    expect(check({ e, types: ['string', 'number', 'string'] }).messages).toEqual(['0: a number is needed here; this is a string', '99: a string branch of if requires strings in all branches']);
  });
});
