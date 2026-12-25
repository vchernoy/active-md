// Synthetic research probe only. Build workspace packages first, then run this file with Node.
import assert from 'node:assert/strict';
import { renderActive } from '@vchernoy/remark-active';
import { createSession, canonicalStructuredInputs, inputMembers } from '@vchernoy/calc';
function render(source) {
  const result = renderActive('\x60\x60\x60calc\n'+source+'\n\x60\x60\x60');
  assert.deepEqual(result.messages, []);
  assert.ok(result.program);
  return result.program;
}
const program = render([
  'input x = 2 in 0..10', 'input y = 3 in 0..10', 'out = x+y',
  'p = {n: out, nested: {s: "abc"}, xs: [x,y]}',
  'maybe = if x>0 then x else none', 'quotient = 10 / x',
].join('\n'));
const s = createSession(program);
assert.deepEqual(s.get('out'), {kind:'value',value:5});
assert.deepEqual(s.get('p'), {kind:'record',fields:['n','nested','xs']});
assert.deepEqual(s.get('p.nested.s'), {kind:'string',value:'abc'});
assert.deepEqual(s.get('p.xs'), {kind:'array',items:[2,3]});
assert.equal(program.names.has('pi'),false);
assert.equal(s.get('pi').value,Math.PI);
assert.ok(program.names.has('p.nested.s'));
assert.equal(s.get('unknown'),undefined);
s.batch(()=>{
  assert.equal(s.set('x',4),undefined);
  assert.equal(s.set('y',99),'enter a number from 0 to 10');
  assert.equal(s.get('out').value,5);
});
assert.equal(s.get('out').value,7); // partial writes: batch is NOT transaction
assert.equal(createSession(program).get('out').value,5);
assert.equal(s.set('x',0),undefined);
assert.equal(s.get('maybe').kind,'none');
assert.equal(s.get('quotient').kind,'error');
assert.equal(s.get('quotient').message,'division by zero');
const arrays = render(Array.from({length:9},(_,i)=>
  'input a'+i+' = ['+(i<8?Array.from({length:250},(_,j)=>j).join(','):'')+']'
).join('\n')+'\nn = len(a0)+len(a8)');
const edits = new Map([['a8',[99]],['a0',[]]]);
const first = createSession(arrays);
const firstErrors = first.batch(()=>[...edits].map(([k,v])=>first.set(k,v)));
assert.equal(firstErrors[0],'array inputs can hold at most 2000 values in one document');
assert.equal(firstErrors[1],undefined);
assert.equal(first.get('n').value,0);
const reversed = createSession(arrays);
assert.deepEqual(reversed.batch(()=>[...edits].reverse().map(([k,v])=>reversed.set(k,v))),[undefined,undefined]);
assert.equal(reversed.get('n').value,1);
assert.deepEqual([...canonicalStructuredInputs(arrays,edits)].map(([k,v])=>[k,inputMembers(v)]),[['a0',0],['a8',1]]);
assert.deepEqual([...canonicalStructuredInputs(arrays,new Map([['a8',[99]]]))],[]);
console.log('Scenario API probes passed: structured reads, unknown and builtin names, missing/error distinction, fresh defaults, partial batch, order-dependent cap and canonical final snapshot.');
