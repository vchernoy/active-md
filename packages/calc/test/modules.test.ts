import { expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse } from '../src/index.js';

const program = (text: string) => parse([{ id: 'lib', text }]);

it('links earlier modules across blocks and keeps private helpers and data separate', () => {
  const p = parse([{ id: 'data', text: `
    module market {
      prices = [{price: 10}, {price: 15}]
      export {prices}
    }
    module finance {
      factor = 2
      fn scale(n) n * factor
      fn cost(row, units) scale(row.price * units)
      export {cost}
    }` }, { id: 'model', text: `
    module portfolio {
      import market
      import finance
      factor = 1
      fn value(n) finance.cost(market.prices[factor], n)
      initial = value(1)
      export {value, initial}
    }
    input shares = 3
    factor = 7
    total = portfolio.value(shares) + portfolio.initial` }]);
  expect(p.diagnostics).toEqual([]);
  const session = createSession(p);
  expect(session.get('total')).toEqual({ kind: 'value', value: 120 });
  const binding = session.compile('portfolio.value(shares)');
  session.set('shares', 5);
  expect(binding.evaluate()).toEqual({ kind: 'value', value: 150 });
  expect(session.get('total')).toEqual({ kind: 'value', value: 180 });
  expect(session.compile('finance.scale(1)').evaluate().kind).toBe('error');
});

it('keeps existing identifiers, block locals, parameters, constants and loop variables lexical', () => {
  const p = program(`module = 1; import = 2; export = 3; pi = 0
    module lib {
      k = 9
      fn run(k) { xs = for x in [1, 2] do x + k; sum(xs) + floor(pi) }
      export {run, k}
    }
    answer = lib.run(2) + module + import + export`);
  expect(p.diagnostics).toMatchObject([{ severity: 'warning', name: 'pi' }]);
  expect(createSession(p).get('answer')).toEqual({ kind: 'value', value: 16 });
});

it.each([
  ['x = outer', 'outer'], ['x = helper(1)', 'helper'], ['x = later; later = 4', 'later'],
  ['input x = [1]', '[1]'], ['module nested { x=1; export {x} }', 'module'],
  ['import missing', 'missing'], ['x = 1; export {y}', 'y'], ['x = 1; export {x, x}', 'x}'],
  ['x = 1; x = 2', 'x = 2'], ['x = earlier.f(1)', 'earlier'],
])('rejects %s at the offending source position and recovers outside the module', (body, token) => {
  const text = `outer = 1; fn helper(n) n; module earlier { fn f(n) n; export {f} }
module bad {
${body}
export {x}
}
after = 42`;
  const p = program(text);
  expect(p.diagnostics[0]).toMatchObject({ severity: 'error', span: { block: 'lib', line: 3, column: body.indexOf(token) + 1 } });
  expect(createSession(p).get('after')).toEqual({ kind: 'value', value: 42 });
  expect(p.names.has('x')).toBe(false);
});

it('enforces visibility, collisions and aggregate definition limits', () => {
  const lib = 'module lib { hidden = 1; x = hidden; fn f(a) a; export {x, f} }';
  for (const statement of ['y = lib.hidden', 'y = hidden', 'lib = 1', lib, 'y = lib.f()']) {
    expect(program(lib + '\n' + statement).diagnostics.some(d => d.severity === 'error')).toBe(true);
  }
  const p = parse([{ id: 'lib', text: lib }], { ...DEFAULT_LIMITS, maxDefinitions: 2 });
  expect(p.diagnostics[0]?.message).toMatch(/too many definitions/);
});

it.each([
  'fn g(m) m.f()+m; y=g(2)',
  'y={m={a:1}; m.f()+m.a}',
  'y=sum(for m in [1] do m.f()+m)',
])('rejects qualified calls hidden by a local in %s', text => {
  const p = program('module m { fn f() 7; export {f} }\n' + text);
  expect(p.diagnostics).toContainEqual(expect.objectContaining({ severity: 'error', message: expect.stringContaining('not a module') }));
});

it('does not capture a private constant before a local definition', () => {
  const p = program('module m { k=7; fn f() { a=k; k=2; a+k }; export {f} }; y=m.f()');
  expect(p.diagnostics.some(d => d.severity === 'error')).toBe(true);
});

it('uses built-in len even when the document has a value named len', () => {
  const p = program('len=2; module m { x=len([1,2,3]); export {x} }; y=m.x');
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('y')).toEqual({ kind: 'value', value: 3 });
});

it('never applies unimported calculator defaults to a private helper with the same name', () => {
  const library = 'module m {input x=2; export{x}}; module l {fn m(n) n*2; y=m(';
  const end = '); export{y}}; v=l.y';
  const p = program(library + '3' + end);
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('v')).toEqual({ kind: 'value', value: 6 });
  expect(program(library + end).diagnostics.some(d => d.severity === 'error')).toBe(true);
});

it('counts invalid calculator members and reports author names', () => {
  const text = 'module m {input x=2; z=x.y; export{z}}';
  expect(program(text).diagnostics[0]?.message).toContain('"x"');
  const p = parse([{ id: 'm', text }], { ...DEFAULT_LIMITS, maxDefinitions: 2 });
  expect(p.diagnostics.some(d => d.message.includes('too many definitions'))).toBe(true);
});
