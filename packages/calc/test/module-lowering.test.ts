import { describe, expect, it } from 'vitest';
import { parseDocument } from '../src/document-parser.js';
import { resolveModuleCall } from '../src/module-call.js';
import { ParseError } from '../src/parse-error.js';
import { rewriteNames } from '../src/rewrite-names.js';
import { DEFAULT_LIMITS, type Expr, type ModuleCalls } from '../src/types.js';

const read = (text: string) => parseDocument([{ id: 'c', text }], DEFAULT_LIMITS, undefined);
const expr = (text: string): Expr => {
  const [s] = read(`x = ${text}`).statements;
  if (s?.kind !== 'value') throw new Error(`${text} is no expression`);
  return s.expr;
};
/** The names that `e` reads and calls, in order. */
function names(e: unknown): string[] {
  if (e === null || typeof e !== 'object') return [];
  const { kind, name, fn } = e as { kind?: unknown; name?: unknown; fn?: unknown };
  if (kind === 'ref') return [`${name}`];
  return [...(kind === 'call' ? [`${fn}()`] : []), ...Object.entries(e).filter(([k]) => k !== 'span').flatMap(([, v]) => names(v))];
}
const message = (f: () => unknown): string => {
  try { f(); } catch (e) { if (e instanceof ParseError) return e.message; throw e; }
  throw new Error('nothing was thrown');
};

const ORDER = 'module order { input price = 10\n input rate = 0.2\n fn taxed(v) v * (1 + rate)\n total = taxed(price)\n export { total, taxed } }';

describe('the members of a module', () => {
  const errors = (text: string) => read(text).diagnostics.map(d => [d.message, d.span.start]);

  it.each(['b = 2', 'export { a }', 'import other', 'input b = 1', '* 2'])('end with the export, so "%s" after it is an error', after => {
    const text = `module other { a = 1\n export { a } }\nmodule m { a = 1\n export { a }`;
    expect(errors(`${text}\n;\n}`)).toEqual([]);
    expect(errors(`${text}\n ${after} }`)).toEqual([['export must end the module', text.length + 2]]);
  });

  it('call only the calculators that the module imports', () => {
    const libraries = 'module a { input x = 1\n y = x\n export { y } }\nmodule b { input x = 2\n y = x\n export { y } }\n';
    const user = (imports: string, members: string) => `${libraries}module m { ${imports}\n ${members}\n export { z } }`;
    expect(read(user('import a', 'z = a({ x: 5 }).y')).statements.at(-2)).toMatchObject({ expr: { kind: 'field', of: { kind: 'call', fn: 'a', args: [{ value: 5 }] } } });
    const call = user('import a', 'z = b().y');
    expect(errors(call)).toEqual([['unknown function "b" in module "m"', call.indexOf('b().y')]]);
    // A calculator that isn't imported doesn't change a call to the module's own function of that name.
    const own = read(user('import a', 'fn b(r) r.x\n z = b({ x: 5 })'));
    expect(own.diagnostics).toEqual([]);
    expect(own.statements.at(-2)).toMatchObject({ expr: { kind: 'call', fn: expect.stringMatching(/^@.*b$/), args: [{ kind: 'record' }] } });
  });
});

describe('a module as definitions', () => {
  it('without inputs: private values, functions, and a record of what it exports', () => {
    const { statements, diagnostics } = read('module m { a = 2\n fn twice(x) x * a\n b = twice(a)\n export { b, twice } }');
    expect(diagnostics).toEqual([]);
    expect(statements.map(s => s.kind)).toEqual(['value', 'function', 'value', 'value']);
    expect(statements.map(s => s.name)).toEqual([expect.stringMatching(/a$/), 'm.twice', expect.stringMatching(/b$/), 'm']);
    // Nothing a document can write spells a private name.
    expect(statements[0]!.name).toMatch(/^@/);
    expect(names(statements[2])).toEqual(['m.twice()', statements[0]!.name]);
  });

  it('with inputs: one function of them, and helpers that get the inputs they read', () => {
    const { statements, calculators, diagnostics } = read(ORDER);
    expect(diagnostics).toEqual([]);
    const main = statements.find(s => s.name === 'order');
    expect(main).toMatchObject({ kind: 'function', body: { kind: 'block' }, memberCount: expect.any(Number) });
    expect([...calculators.get('order')!.defaults]).toEqual([['price', 10], ['rate', 0.2]]);
    const helper = statements.find(s => s.kind === 'function' && s !== main);
    expect(helper).toMatchObject({ params: [expect.any(String), 'v'] });
  });

  it('an instance binds some inputs and shares the function', () => {
    const { statements, calculators } = read(`${ORDER}\nmodule cheap = order with { price: 3 }`);
    const cheap = calculators.get('cheap')!;
    expect(cheap.target).toBe('order');
    expect(cheap.defaults.get('price')).toBe('cheap::price');
    expect(statements.at(-1)).toMatchObject({ kind: 'value', name: 'cheap::price' });
    expect([...cheap.helpers!.keys()]).toEqual(['taxed']);
  });
});

describe('a call to a module', () => {
  const calculators: ModuleCalls = read(`${ORDER}\nmodule cheap = order with { price: 3, rate: 0 }`).calculators;
  const span = { block: 'c', start: 0, end: 1, line: 1, column: 1 };
  const call = (fn: string, args: Expr[], qualifier?: string) => resolveModuleCall(calculators, fn, args, qualifier, span);

  it('gives every input, from the call or its default', () => {
    expect(call('order', [expr('{ rate: q }')])).toMatchObject({ fn: 'order', args: [{ kind: 'num', value: 10 }, { kind: 'ref', name: 'q' }] });
    expect(call('cheap', [])).toMatchObject({ fn: 'order', qualifier: 'cheap', args: [{ name: 'cheap::price' }, { name: 'cheap::rate' }] });
  });
  it('waits for the fields of a record that isn\'t written out', () => {
    expect(call('order', [expr('r')])).toMatchObject({ moduleKeys: ['price', 'rate'], args: [{ name: 'r' }, { value: 10 }, { value: 0.2 }] });
  });
  it('gives a helper of an instance the inputs it reads', () => {
    expect(call('cheap.taxed', [expr('5')], 'cheap')).toMatchObject({ args: [{ name: 'cheap::rate' }, { value: 5 }], authored: { name: 'cheap.taxed', hidden: 1 }, qualifier: 'cheap' });
  });
  it('leaves other calls as they are', () => {
    const args = [expr('1')];
    expect(call('sum', args)).toEqual({ fn: 'sum', args });
    expect(call('other.f', args, 'other')).toEqual({ fn: 'other.f', args, qualifier: 'other' });
    expect(resolveModuleCall(undefined, 'order', args, undefined, span)).toEqual({ fn: 'order', args });
  });
  it('rejects what the module doesn\'t take', () => {
    expect(message(() => call('order', [expr('{ cost: 1 }')]))).toBe('unknown input "cost" of module "order"');
    expect(message(() => call('order', [expr('r'), expr('s')]))).toBe('order accepts one record or no arguments');
    expect(message(() => call('cheap.taxed', [], 'cheap'))).toBe('cheap.taxed takes 1 arguments, got 0');
    expect(message(() => call('order.taxed', [expr('1')], 'order'))).toBe('order.taxed requires a binding for "rate"');
  });
});

describe('rewriting names', () => {
  const prefixed = (text: string) => names(rewriteNames(expr(text), { ref: e => ({ ...e, name: `m.${e.name}` }), call: e => `m.${e.fn}` }));
  it('changes free names and calls only', () => {
    expect(prefixed('f(a) + b.c')).toEqual(['m.f()', 'm.a', 'm.b']);
    expect(prefixed('{ a = b; a + c }')).toEqual(['m.b', 'a', 'm.c']);
    expect(prefixed('{ b = a; a = 1; a + b }')).toEqual(['a', 'a', 'b']); // a later local hides the name too
    expect(prefixed('for x in xs if x > y do x')).toEqual(expect.arrayContaining(['m.xs', 'x', 'm.y']));
    expect(prefixed('fold s = s for x in x do s + x')).toEqual(['m.s', 'm.x', 's', 'x']);
  });
});
