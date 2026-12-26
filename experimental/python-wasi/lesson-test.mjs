import assert from 'node:assert/strict';
import {replayEvents} from './lesson-client.mjs';

const source='total = 0\nfor value in range()\n    total += value\nprint(total)';
const result=trace=>({status:'result',trace,traceTruncated:false});
assert.deepEqual(replayEvents(source,result([1,2,3,2,4])),[
 {line:1,text:'total = 0'}, {line:2,text:'for value in range()'},
 {line:3,text:'    total += value'}, {line:2,text:'for value in range()'}, {line:4,text:'print(total)'},
]);
assert.equal(replayEvents(source,{...result(Array(64).fill(2)),traceTruncated:true}).length,64);
for(const invalid of [[],[0],[5],[-1],[2.5],['2'],Array(1),Array(65).fill(1)])assert.equal(replayEvents(source,result(invalid)),null);
for(const bad of [null,{status:'timeout'}, {...result([1]),traceTruncated:undefined},{...result([1]),status:'error'}])assert.equal(replayEvents(source,bad),null);
assert.equal(replayEvents('x'.repeat(8193),result([1])),null);
assert.equal(replayEvents('<script>plain</script>',result([1]))[0].text,'<script>plain</script>');
console.log('Lesson trace projection: bounded actual source line references, malformed/missing results rejected PASS');
