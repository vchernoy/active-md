import { expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

const source = {
  id: 'mortgage', text: `module mortgage {
    input rate = 2
    input principal = 10
    factor = rate + 1
    fn scale(n) n * factor
    fn paymentFor(amount) scale(amount)
    total = paymentFor(principal)
    export {total, paymentFor}
  }`,
};
const model = (text: string) => parse([source, { id: 'article', text }]);
const num = (value: number) => ({ kind: 'value', value });
const bound = 'module fixed = mortgage with {rate: 4, principal: 3}';

it('captures private computed values through a chain of calls in each invocation', () => {
  const p = model(`base = mortgage()
    changed = mortgage({rate: 5})
    explicit = mortgage({principal: 8, rate: 1})`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.get('base')).toEqual({ kind: 'record', fields: ['total'] });
  expect(['base.total', 'changed.total', 'explicit.total'].map(k => s.get(k))).toEqual([30, 60, 16].map(num));
});

it('keeps qualified function calls, direct results and per-call overrides independent across aliases', () => {
  const p = model(`input current = 2
    module variable = mortgage with {rate: current, principal: 3}
    ${bound}
    direct = variable.total
    called = variable.paymentFor(3)
    alternate = variable({rate: 9}).total
    after = variable.paymentFor(3)
    unchanged = fixed.paymentFor(3)`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  const expression = s.compile('variable.paymentFor(4)');
  const read = () => [...['direct', 'called', 'alternate', 'after', 'unchanged'].map(k => s.get(k)), expression.evaluate()];
  expect(read()).toEqual([9, 9, 30, 9, 15, 12].map(num));
  s.set('current', 6);
  expect(read()).toEqual([21, 21, 30, 21, 15, 28].map(num));
  expect([...s.allInputValues()]).toEqual([['current', 6]]);
  s.reset();
  expect(read()).toEqual([9, 9, 30, 9, 15, 12].map(num));
});

it('distinguishes captured values from identically named caller locals', () => {
  const p = model(`${bound}
    fn quote(factor) fixed.paymentFor(factor)
    a = quote(7)
    b = { rate = 6; fixed.paymentFor(rate) }
    c = sum(for factor in [1, 2] do fixed.paymentFor(factor))`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(['a', 'b', 'c'].map(k => s.get(k))).toEqual([35, 30, 15].map(num));
});

it('retains structural parameter inference while capturing numeric inputs', () => {
  const p = parse([{ id: 'article', text: `module pricing {
    input rate = 2
    fn quote(row) rate * row.units
    base = quote({units: 1})
    export {base, quote}
  }
  module local = pricing with {rate: 3}
  a = local.quote({units: 4})
  b = local.quote({units: 6, price: 10})` }]);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(['a', 'b'].map(k => s.get(k))).toEqual([12, 18].map(num));
});

it.each([
  'x = fixed.scale(2)',
  'x = fixed.paymentFor()',
  'x = fixed.paymentFor("two")',
  'result = fixed(); x = result.paymentFor(2)',
  'x = fixed.paymentFor',
])('rejects an invalid qualified use at the call site (%s)', statement => {
  const p = model(`${bound}\n${statement}\nafter = 42`);
  expect(p.diagnostics.find(d => d.severity === 'error')?.span).toMatchObject({ block: 'article', line: 2 });
  expect(createSession(p).get('after')).toEqual(num(42));
});

it.each(['later', 'outside', 'f(n)'])('rejects invalid helper dependencies at the declaration (%s)', expression => {
  const p = parse([{ id: 'bad', text: `outside = 5
module calc {
  input k = 1
  fn f(n) n + ${expression}
  later = k + 1
  result = f(later)
  export {result, f}
}` }]);
  expect(p.diagnostics.find(d => d.severity === 'error')?.span).toMatchObject({ block: 'bad', line: 4 });
});

it('requires only the inputs actually captured through a helper chain', () => {
  const p = model('module partial = mortgage with {rate: 3}; v = partial.paymentFor(5)');
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('v')).toEqual(num(20));
  const missing = model('module partial = mortgage with {principal: 2}; v = partial.paymentFor(5)');
  expect(missing.diagnostics[0]?.message).toContain('rate');
});

it('does not capture the caller of a private helper when a parameter shadows an input', () => {
  const p = parse([{ id: 'article', text: `module test {
    input k = 2
    fn times(x) x * k
    fn shadow(k) times(k)
    v = shadow(3)
    export {v, shadow}
  }
  module fixed = test with {k: 4}
  x = fixed.shadow(7)
  y = test({k: 5}).v` }]);
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('x')).toEqual(num(28));
  expect(createSession(p).get('y')).toEqual(num(15));
});

it('shares intermediate values even when used twice per step by an exported helper', () => {
  const defs = Array.from({ length: 20 }, (_, i) => `a${i+1}=a${i}+a${i}`).join('; ');
  const p = parse([{ id: 'calc', text: `module m {input x=1; a0=x; ${defs}; fn f(n) n*a20; export{a20,f}}
    module fixed = m with {x: 2}
    v=m().a20
    w=fixed.f(1)` }]);
  expect(p.diagnostics).toEqual([]);
  const session = createSession(p);
  expect(session.get('v')).toEqual(num(1048576));
  expect(session.get('w')).toEqual(num(2097152));
});

it('uses the authored argument number and excludes exported captures from unused warnings', () => {
  const text = 'module m {input z=1; fn f(y) y*z; a=2; export{a,f}}; module alias=m with {z:4};';
  expect(parse([{id:'b', text: text+'v=alias.f(3)'}]).diagnostics).toEqual([]);
  expect(parse([{id:'b', text: text+'v=alias.f("A")'}]).diagnostics[0]?.message).toContain('argument 1 of alias.f');
});

it('keeps imports and built-ins in the declaration scope of captured values', () => {
  const p = parse([{ id: 'calc', text: `module prices {n=2; export{n}}
    module m {
      import prices
      input x=1
      z=prices.n*x
      count=len([1,2])
      fn f(prices) z*prices.n
      fn g(len) count*len
      a=f({n:5})
      export{a,f,g}
    }
    module b=m with{x:3}
    v=b.f({n:5})
    w=b.g(7)` }]);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.get('v')).toEqual(num(30));
  expect(s.get('w')).toEqual(num(14));
});

it('checks conflicts with helper parameters before adding captured locals', () => {
  const p = parse([{ id: 'm', text: 'module m {input x=2;z=x*2;fn f(n) {n=7; z*n}; a=f(4); export{a,f}}' }]);
  expect(p.diagnostics[0]?.message).toContain('already a parameter');
});
