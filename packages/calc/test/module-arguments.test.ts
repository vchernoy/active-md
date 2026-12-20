import { it, expect } from 'vitest';
import { parse, createSession } from '../src/index.js';

const lib = { id: 'lib', text: `module loan {
 input principal = 100
 input rate = 5
 interest = principal * rate / 100
 export {interest}
}` };
const program = (text: string) => parse([lib, {id:'page', text}]);
const num = (value: number) => ({kind:'value', value});

it('accepts named records, computed updates, branches and functions returning records', () => {
  const p = program(`input amount=200
    base={principal:amount, rate:6}
    fn make(x) {principal:x, rate:7}
    a=loan(base).interest
    b=loan(base with {rate:8}).interest
    c=loan(if amount>100 then base else make(amount)).interest
    d=loan(make(amount)).interest
    fn wrapped(x) loan(make(x)).interest
    e1=wrapped(amount)
    f=loan({ p=amount; {principal:p} }).interest`);
  expect(p.diagnostics).toEqual([]);
  const session = createSession(p);
  const binding = session.compile('loan(base with {rate: 9}).interest');
  const read = () => [...['a','b','c','d','e1','f'].map(k => session.get(k)), binding.evaluate()];
  expect(read()).toEqual([12,16,12,14,14,10,18].map(num));
  session.set('amount',100);
  expect(read()).toEqual([6,8,7,7,7,5,9].map(num));
});

it('resolves loop records, partial overrides, and discarded erroneous bindings', () => {
  const p = program(`module scenario=loan with {principal: 300,rate: 1/0}
    rows=[{rate:2},{rate:4}]
    total=sum(for row in rows do scenario(row).interest)
    item={rate:7}
    v=scenario(item).interest`);
  expect(p.diagnostics).toEqual([]);
  const s=createSession(p);
  expect(s.get('total')).toEqual(num(18));
  expect(s.get('v')).toEqual(num(21));
});

it('preserves typed nested fields and shares a single argument expression', () => {
  const p = program(`module quote {
    input product={ticker:"VOO",prices:[1,2]}
    input shares=1
    total=product.prices[0]*shares
    export {total}
  }
  fn make(n) {shares:n,product:{ticker:"AAA",prices:[7,8]}}
  x=quote(make(4)).total`);
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('x')).toEqual(num(28));
});

it.each(['{bad:1}', '{principal:"wrong"}', '[1,2]', '5'])('rejects invalid overrides %s at the call', source => {
  const p=program(`item=${source}\nbad=loan(item).interest\nok=loan().interest`);
  expect(p.diagnostics[0]?.span).toMatchObject({block:'page',line:2,column:10});
  expect(createSession(p).get('ok')).toEqual(num(5));
});

it('rejects generic parameters whose fields are unknown when the function is defined', () => {
  const p=program('fn opaque(r) loan(r).interest');
  expect(p.diagnostics[0]?.message).toContain('statically known');
});

it('keeps nested record calls linear even with multiple outputs', () => {
  const nested = 'pair('.repeat(25) + 'base' + ')'.repeat(25);
  const p = program(`module pair {input x=0;input y=0; export {x,y}}
    base={x:7,y:3}
    v=${nested}.x`);
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('v')).toEqual(num(7));
});
