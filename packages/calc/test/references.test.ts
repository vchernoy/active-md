import { describe, expect, it } from 'vitest';
import { bindCalls, checkCalls, checkNesting, freeNames } from '../src/calls.js';
import { parseDocument } from '../src/document-parser.js';
import { MAX_NESTING } from '../src/expr-nesting.js';
import { parse } from '../src/parser.js';
import { collectRefs, functionScope, unknownName, type Call, type RefContext } from '../src/references.js';
import type { StatementOf } from '../src/statement.js';
import { DEFAULT_LIMITS, type Diagnostic, type Expr, type Span } from '../src/types.js';

const statement = (text: string) => parseDocument([{ id: 'c', text }], DEFAULT_LIMITS, undefined).statements[0]!;
const expr = (text: string): Expr => {
  const s = statement(`x = ${text}`);
  if (s.kind !== 'value') throw new Error(`${text} is no expression`);
  return s.expr;
};
const collect = (text: string, context: RefContext = {}) => {
  const refs = new Map<string, Span>(), problems: Diagnostic[] = [], warnings: Diagnostic[] = [], calls: Call[] = [];
  collectRefs(expr(text), refs, problems, { warnings, calls, ...context });
  return { refs: [...refs.keys()], problems: problems.map(d => d.message), warnings: warnings.map(d => d.message), calls: calls.map(c => `${c.name}/${c.args}`) };
};

describe('what an expression reads', () => {
  it('leaves out locals, loop names and built-ins', () => {
    expect(collect('{ a = p; b = a + q; b } + abs(r.f)')).toEqual({ refs: ['p', 'q', 'r'], problems: [], warnings: [], calls: [] });
    expect(collect('for x in xs if x > lo then x + y').refs).toEqual(['xs', 'lo', 'y']);
    expect(collect('fold s = s0 for x in xs do s + x + z').refs).toEqual(['s0', 'xs', 'z']);
    expect(collect('f(a) + sum(xs)').calls).toEqual(['f/1', 'sum/1']);
  });

  it('applies the rules of a block', () => {
    expect(collect('{ a = a; a }').problems).toEqual(['"a" can\'t refer to itself']);
    expect(collect('{ a = b; b = 1; a }').problems).toEqual(['"b" is used before its definition in this block']);
    expect(collect('{ a = 1; a = 2; a }').problems).toEqual(['"a" is already defined in this block']);
    expect(collect('{ a = 1; { b = a; a = 2; b } }').problems).toEqual(['"a" is used before its definition in this block']);
    expect(collect('{ f = 1; f(f) }').problems).toEqual(['"f" is a local name here, not a function']);
  });

  it('takes a local that is called for used: one mistake, one message', () => {
    expect(collect('{ xs = [1, 2]; xs(0) }')).toMatchObject({ problems: ['"xs" is a local name here, not a function'], warnings: [] });
    expect(collect('{ f = 1; { g = 2; f(g) } }').warnings).toEqual([]);
    expect(collect('{ f = 1; { f = 2; f(3) } }').warnings).toEqual(['the local "f" is not used by the block\'s result']);
  });

  it('counts one argument in the singular', () => {
    expect(collect('max() + round()').problems).toEqual(['max takes at least 1 argument, got 0', 'round takes 1 or 2 arguments, got 0']);
  });

  it('warns about a local that nothing reads, once, and not after a redefinition', () => {
    expect(collect('{ a = 1; 2 }').warnings).toEqual(['the local "a" is not used by the block\'s result']);
    expect(collect('for { a, b } in xs do a').warnings).toEqual(['the name "b" in the pattern is not used by the loop']);
    expect(collect('{ a = 1; a = 2; 3 }').warnings).toEqual(['the local "a" is not used by the block\'s result']);
    const used: Span[] = [], unused: Diagnostic[] = [];
    expect(collect('{ a = 1; b = 2; a }', { onLocalUse: s => { used.push(s); }, onUnusedLocal: w => { unused.push(w); } }).warnings).toEqual([]);
    expect([used.length, unused.length]).toEqual([1, 1]);
  });

  it('checks the arguments of built-ins, and calls to others only without a collector', () => {
    expect(collect('abs(1, 2)').problems).toEqual(['abs takes 1 argument, got 2']);
    const problems: Diagnostic[] = [];
    collectRefs(expr('f(1) + len()'), new Map(), problems);
    expect(problems.map(d => d.message)).toEqual(['unknown function "f"', expect.stringContaining('len')]);
  });
});

it('the scope of a function rejects a name that is there twice', () => {
  const scope = (text: string, params?: string[]) => {
    const problems: Diagnostic[] = [];
    const { names, visible } = functionScope({ ...statement(text) as StatementOf<'function'>, ...(params ? { params } : {}) }, problems);
    return [[...names.keys()], [...visible], problems.map(d => d.message)];
  };
  expect(scope('fn f(a, b) a + b')).toEqual([['a', 'b'], ['a', 'b'], []]);
  expect(scope('fn f(a, b) a', ['a', 'a'])).toEqual([['a'], ['a'], ['"a" is already a parameter of f']]);
  expect(scope('fn f(a) { a = 1; a }')[2]).toEqual(['"a" is already a parameter of f']);
});

describe('an unknown name', () => {
  const program = parse([{ id: 'c', text: 'total = 1' }]);
  const at = { block: 'c', start: 9, end: 10, line: 3, column: 1 };
  it('says where a local of that name is, or what is close', () => {
    const locals = new Map<string, Span>();
    collect('{ t = 1; t } + sum(for v in xs do v)', { locals });
    const lines = new Map([['c', 10]]);
    expect(unknownName('t', at, locals, { ...program, lines })).toMatch(/^unknown name "t"; "t" is local to the block .*10/);
    expect(unknownName('v', at, locals, program)).toBe('unknown name "v"; "v" is local to the for');
    expect(unknownName('totl', at, locals, program)).toContain('"total"');
    expect(unknownName('_', at, locals, program)).toBe('"_" is a placeholder and has no value');
  });
  it('says nothing about the locals of a host\'s module', () => {
    const local = new Map([['t', { ...at, block: 'host' }]]);
    expect(unknownName('t', at, local, { ...program, lines: Object.assign(new Map<string, number>(), { modules: new Map([['host', 'rates']]) }) })).toBe('unknown name "t"');
  });
});

describe('calls to functions', () => {
  const program = parse([{ id: 'c', text: 'rate = 2\nfn f(x) x * rate\nfn sum(x) x + nosuch\nbad = f(1)' }]);
  const check = (text: string, options: { self?: string; firstAt?: Map<string, Span> } = {}) => {
    const problems: Diagnostic[] = [], calls: Call[] = [];
    collectRefs(expr(text), new Map(), problems, { calls });
    checkCalls(calls, { ...program, ...(options.firstAt ? { firstAt: options.firstAt } : {}) }, problems, options.self);
    return problems.map(d => d.message);
  };

  it('need a function defined above, with that many arguments', () => {
    expect(check('f(1)')).toEqual([]);
    expect(check('f()')).toEqual(['f takes 1 argument, got 0']);
    expect(check('rate(1)')).toEqual(['"rate" is not a function']);
    expect(check('g(1)')).toEqual([expect.stringMatching(/^unknown function "g"/)]);
    expect(check('g(1)', { self: 'g' })).toEqual(['"g" can\'t call itself; a function can call only functions defined above it']);
    expect(check('g(1)', { firstAt: new Map([['g', expr('1').span]]) })).toEqual(['"g" is defined later; a function must be defined above its calls']);
    expect(check('len(1, 2)')).toEqual([expect.stringContaining('len')]);
    // A function with an error takes the place of the built-in, but its parameters aren't known.
    expect(check('sum(1, 2)')).toEqual([]);
  });

  it('add what the function reads, or the function when it has an error', () => {
    const calls = [{ name: 'f', span: expr('1').span, args: 1 }, { name: 'sum', span: expr('1').span, args: 1 }];
    expect([...freeNames(['a'], calls, program)]).toEqual(['a', 'rate', 'sum']);
    expect([...freeNames(['a'], calls, {})]).toEqual(['a', 'f', 'sum']);
  });

  it('are linked with their function; one to a function with an error reads its name', () => {
    const bound = bindCalls(expr('abs(f(1)) + sum(2)'), program);
    expect(bound).toMatchObject({ left: { fn: 'abs', args: [{ fn: 'f', target: program.functions!.get('f') }] }, right: { kind: 'ref', name: 'sum' } });
    const e = expr('sum([1])');
    expect(bindCalls(e, { names: new Map() })).toBe(e);
  });

  it('carries what messages show for a private name, but not into the value that exports it', () => {
    const defined = { names: new Map(), modules: ['m'] }, key = (name: string): Expr => ({ ...expr('x'), name } as Expr);
    expect(bindCalls(key('@0:n'), defined)).toEqual({ ...key('@0:n'), shown: 'm.n' });
    expect([key('@0:n'), key('n')].map(e => bindCalls(e, defined, 'm.n'))).toEqual([key('@0:n'), key('n')]);
    // These keys tell the name on their own, and the hidden ones show none.
    for (const e of ['cheap::n', 'm.n', '$n', '#param0'].map(key)) expect(bindCalls(e, defined)).toBe(e);
    const calls = ['@0:f', 'm::f', 'f'].map(fn => bindCalls({ ...expr('f(1)'), fn } as Expr, defined));
    expect(calls).toMatchObject([{ shown: 'm.f' }, { shown: 'm.f' }, { fn: 'f' }]);
    expect(calls[2]).not.toHaveProperty('shown');
  });

  it('may nest only so deep together', () => {
    const f = { ...program.functions!.get('f')!, depth: MAX_NESTING - 3 };
    const problems = (text: string): string[] => {
      const found: Diagnostic[] = [], e = bindCalls(expr(text), { ...program, functions: new Map([['f', f]]) });
      checkNesting(e, [{ name: 'f', span: e.span, args: 1 }], found);
      checkNesting(e, [], found); // without calls, the parser's own limit is enough
      return found.map(d => d.message);
    };
    expect(problems('f(1) + 1')).toEqual([]);
    expect(problems('f(1 + 1) + 1')).toEqual([`the calculation nests too deeply with the functions it calls (${MAX_NESTING + 1} levels, limit ${MAX_NESTING})`]);
  });
});
