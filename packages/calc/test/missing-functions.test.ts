import { describe, expect, it } from 'vitest';
import { Functions } from '../src/missing-functions.js';
import { Problems } from '../src/missing-problems.js';
import type { Analysis } from '../src/missing-rule.js';
import { inside } from '../src/missing-scope.js';
import { MISSING, PRESENT } from '../src/missing-values.js';
import type { Expr, UserFunction } from '../src/types.js';
import { left, parts } from './missing-parts.js';
import { at, ref } from './resolving.js';

const fn = (name: string, binders: string[], body: Expr): UserFunction => ({ name, params: binders, binders, paramSpans: [], body, span: at(0), free: new Set(), depth: 1 });
const call = (target: UserFunction, arg: Expr, start: number): Expr => ({ kind: 'call', fn: target.name, target, args: [arg], span: at(start) });
/** A decision on `of`, which needs a number. */
const decides = (of: Expr, start: number): Expr => ({ kind: 'not', arg: of, span: at(start) });

/** Functions whose bodies are names, decisions and calls, read by a stand-in for the rules. `reads` lists the names that it read. */
function functions(limit = 1000) {
  const p = parts(limit), reads: string[] = [];
  const value: Analysis['value'] = (e, place) => {
    if (e.kind === 'ref') {
      const v = p.names.read(e.name, place);
      reads.push(`${e.name} ${v.k}`);
      return v;
    }
    if (e.kind === 'not') {
      if (value(e.arg, place) !== PRESENT) place.problems.report(e.span, 'it can be missing');
      return PRESENT;
    }
    if (e.kind !== 'call' || !e.target) throw new Error(`no ${e.kind} here`);
    const { value: v, problem } = calls.call(e.target, e.args.map(a => value(a, place)));
    if (problem) place.problems.report(e.span, problem.text, [e.target.name, ...problem.through]);
    return v;
  };
  const calls = new Functions(value, p.kept, p.steps);
  p.names.define('x', MISSING);
  return { ...p, calls, reads };
}

describe('a call', () => {
  it('gives what the body is for its arguments', () => {
    const { calls } = functions(), f = fn('f', ['a'], ref('a'));
    expect([calls.call(f, [PRESENT]), calls.call(f, [MISSING])]).toEqual([{ value: PRESENT }, { value: MISSING }]);
  });

  it('gives the first problem that the arguments cause, with the functions it is in', () => {
    const { calls } = functions(), f = fn('f', ['a'], decides(ref('a'), 5)), g = fn('g', ['a'], call(f, ref('a'), 7)), h = fn('h', ['a'], call(g, ref('a'), 9));
    expect(calls.call(f, [PRESENT])).toEqual({ value: PRESENT });
    expect(calls.call(f, [MISSING])).toEqual({ value: PRESENT, problem: { span: at(5), text: 'it can be missing', through: [] } });
    expect(calls.call(h, [MISSING]).problem).toEqual({ span: at(9), text: 'it can be missing', through: ['g', 'f'] });
  });

  it('is told of no problem that the body has whatever the arguments are', () => {
    const { calls } = functions(), f = fn('f', ['a'], decides(ref('x'), 5)), own = new Problems();
    expect([...calls.own(f, own)]).toEqual(['c:5:6']);
    expect(own.diagnostics()).toHaveLength(1);
    expect(calls.call(f, [MISSING])).toEqual({ value: PRESENT });
  });

  it('takes an argument that is not given for present', () => {
    expect(functions().calls.call(fn('f', ['a', 'b'], ref('b')), [MISSING])).toEqual({ value: PRESENT });
  });

  it('reads the parameters and the document', () => {
    const { calls, reads } = functions();
    calls.call(fn('f', ['x'], ref('x')), [PRESENT]);
    calls.call(fn('g', ['a'], ref('x')), [PRESENT]);
    expect(reads).toEqual(['x present', 'x missing']);
  });
});

describe('a body is analysed', () => {
  it('once with every argument present, and once for each other combination', () => {
    const { calls, reads, values } = functions(), f = fn('f', ['a', 'b'], ref('a'));
    calls.call(f, [PRESENT, PRESENT]);
    expect(reads).toEqual(['a present']);
    for (let i = 0; i < 2; i++) for (const args of [[MISSING, PRESENT], [PRESENT, PRESENT], [PRESENT, MISSING], [values.arrayOf(MISSING), PRESENT]]) calls.call(f, args);
    expect(reads).toEqual(['a present', 'a missing', 'a present', 'a arr']);
    // Another function of the same name is another function.
    calls.call(fn('f', ['a', 'b'], ref('b')), [MISSING, PRESENT]);
    expect(reads.slice(4)).toEqual(['b present', 'b present']);
  });

  it('again for the next expression of a host, when it was one that asked', () => {
    const { calls, reads, kept } = functions(), f = fn('f', ['a'], ref('a'));
    for (let i = 0; i < 2; i++) kept.apart(() => calls.call(f, [MISSING]));
    expect(reads).toEqual(['a present', 'a missing', 'a present', 'a missing']);
    calls.own(f, new Problems());
    reads.length = 0;
    kept.apart(() => calls.call(f, [MISSING]));
    expect(reads).toEqual(['a missing']);
  });

  it('and its own problems are told once', () => {
    const { calls } = functions(), f = fn('f', [], decides(ref('x'), 5)), first = new Problems(), second = new Problems();
    calls.own(f, first);
    calls.own(f, second);
    expect([first.places().size, second.places().size]).toEqual([1, 0]);
  });
});

it('a call takes a step and one for each argument, also when its result is there already', () => {
  const taken = (times: number): number => { const { calls, steps } = functions(100), f = fn('f', ['a', 'b'], ref('a')); for (let i = 0; i < times; i++) calls.call(f, [PRESENT, PRESENT]); return 100 - left(steps); };
  expect(taken(3) - taken(2)).toBe(3);
});
