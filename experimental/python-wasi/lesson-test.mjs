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

// New value-mode protocol is closed to every source except the fixed lesson.
const {LESSON_SOURCE,LESSON_VALUES_MODE,LESSON_VALUES_LIMIT,TRACE_BYTES_LIMIT,validLessonValues,parseLessonValuesTrace}=await import('./lesson-values.mjs');
const {validInput,snapshotInput,validGuestResult,LIMITS}=await import('./limits.mjs');
const {validFrameMessage}=await import('./host.mjs');
const {runGuest,createImportPolicy}=await import('./guest.mjs');
const {replayLessonValues}=await import('./lesson-client.mjs');
const {wasi}=await import('@bjorn3/browser_wasi_shim');
const input={source:LESSON_SOURCE,fixture:'',n:4,trace:LESSON_VALUES_MODE};
assert.equal(validInput(input),true);
for(const bad of [{...input,source:LESSON_SOURCE+'\n'},{...input,source:'print(1)'},{...input,fixture:'x'},
 {...input,n:101},{...input,n:'4'},{...input,trace:'values'},{...input,names:['total']},
 {...input,trace:{mode:LESSON_VALUES_MODE}}])assert.equal(validInput(bad),false);
assert.equal(validInput({...input,source:'print(1)',trace:true}),true);
const inheritedTrace=Object.assign(Object.create({trace:LESSON_VALUES_MODE}),{source:'print(1)',fixture:'',n:4});
assert.equal(validInput(inheritedTrace),false);
assert.equal(validInput(Object.assign(Object.create({trace:LESSON_VALUES_MODE}),{source:LESSON_SOURCE,fixture:'',n:4})),false);
assert.equal(validInput(Object.assign(Object.create({trace:true}),{source:'print(1)',fixture:'',n:4})),false);

// Exact own-key set, data descriptors and no validation-to-use property reads.
let reads=0;
const accessors=['source','fixture','n','trace'].map(key=>Object.defineProperty({...input},key,{get(){reads++;return input[key]}}));
const hiddenTrace=Object.defineProperty({...input,names:['total']},'trace',{enumerable:false});
const hiddenExtra=Object.defineProperty({...input},'names',{value:['total']});
const revoked=Proxy.revocable(input,{});revoked.revoke();
for(const bad of [hiddenTrace,hiddenExtra,{...input,[Symbol('names')]:['total']},
 ...accessors,Object.create(input),Object.assign(Object.create({names:['total']}),input),
 revoked.proxy,new Proxy(input,{ownKeys(){throw Error('ownKeys')}}),
 new Proxy(input,{getOwnPropertyDescriptor(){throw Error('descriptor')}}),
 new Proxy(input,{getPrototypeOf(){throw Error('prototype')}})]){
 assert.equal(validInput(bad),false);assert.equal(snapshotInput(bad),null);
}
assert.equal(reads,0,'never invoke input getters');
const noGet=new Proxy(input,{get(){reads++;throw Error('get')}});
assert.deepEqual(snapshotInput(noGet),input);
assert.equal(reads,0,'snapshot only reads data descriptors');
assert.deepEqual(snapshotInput(Object.freeze({...input})),input);
assert.deepEqual(snapshotInput(Object.assign(Object.create(null),input)),input);
assert.deepEqual(snapshotInput({source:'print(1)',fixture:'',n:4}),{source:'print(1)',fixture:'',n:4,trace:false});
assert.deepEqual(snapshotInput({source:'print(1)',fixture:'',n:4,trace:true}),{source:'print(1)',fixture:'',n:4,trace:true});

const events=[[1,4,null,null],[2,4,0,null],[3,4,0,1],[2,4,1,1]];
assert.ok(validLessonValues(events,4));
const packet=(rows,flag='0')=>new TextEncoder().encode(JSON.stringify(rows)+'\n'+flag);
assert.deepEqual(parseLessonValuesTrace(packet(events),4),{events,truncated:false});
const long=Array(LESSON_VALUES_LIMIT).fill([2,100,5050,100]);
assert.ok(packet(long,'1').length<TRACE_BYTES_LIMIT);
assert.deepEqual(parseLessonValuesTrace(packet(long,'1'),100),{events:long,truncated:true});
const extra=Object.assign([1,4,null,null],{name:'unexpected'});
const extraList=Object.assign([[1,4,null,null]],{name:'unexpected'});
const badEvents=[[[]],[[5,4,null,null]],[[1,3,null,null]],[[1,true,null,null]],[[1,4,-1,1]],
 [[1,4,5051,1]],[[1,4,11,1]],[[1,4,1,0]],[[1,4,1,5]],[[1,4,'1',1]],[[1,4,{},1]],[[1,4,1.5,1]],[[1,4,null]],
 [[1,4,null,null,1]],Array(1),[Array(4)],Array(33).fill(events[0]),[extra],extraList];
for(const malformed of badEvents)assert.equal(validLessonValues(malformed,4),false);
for(const bad of [new Uint8Array(TRACE_BYTES_LIMIT+1),Uint8Array.of(255),new TextEncoder().encode('bad\n0'),
 packet([], '0'),packet(events,'1'),packet(events,'2'),new TextEncoder().encode('[]\n0\n'),packet([[1,4,5051,null]]),packet([[1,4,true,null]])]){
 assert.throws(()=>parseLessonValuesTrace(bad,4));
}
const base={traceTruncated:false,exit:0,error:'',output:'10\n',stderr:'',truncated:false,hostCalls:100,denials:0,
 compiledMs:1,runMs:1,finalPages:640,maxBlocked:true,imports:42};
const values={...base,trace:events.map(event=>event[0]),lessonValues:events};
assert.ok(validGuestResult(values,input));
for(const malformed of [{...values,lessonValues:[]},{...values,lessonValues:undefined},{...values,lessonValues:[[1,4,5051,null]]},
 {...values,trace:[2,2,3,2]},{...values,trace:[]},{...values,traceTruncated:true},{...values,exit:1},
 {...values,error:'failure'},{...values,extra:1},{...values,trace:Object.assign([...values.trace],{extra:1})}]){
 assert.equal(validGuestResult(malformed,input),false);
 assert.equal(validFrameMessage({id:'x',status:'result',result:malformed},'x','executing',input),false);
}
assert.ok(validFrameMessage({id:'x',status:'result',result:values},'x','executing',input));
assert.equal(validFrameMessage({id:'y',status:'result',result:values},'x','executing',input),false);
assert.equal(validFrameMessage({id:'x',status:'result',result:values},'x','startup',input),false);
assert.equal(validGuestResult(values,{...input,trace:true}),false);
assert.equal(validGuestResult(values,{...input,trace:false}),false);
assert.equal(validGuestResult(values,{...input,source:'print(1)'}),false);
assert.equal(validGuestResult(values),false);
const lineOnly={...base,trace:[1,2,3]};
assert.ok(validGuestResult(lineOnly,{...input,trace:true}));
assert.equal(validGuestResult(lineOnly,input),false);
assert.equal(validGuestResult(lineOnly,{...input,trace:false}),false);
assert.deepEqual(replayLessonValues(LESSON_SOURCE,4,{status:'result',...values})[2],{
 line:3,text:'    total += value',values:{n:4,total:0,value:1}});
assert.equal(replayLessonValues(LESSON_SOURCE,4,{status:'result',...values,lessonValues:[[1,4,5051,null]]}),null);
assert.equal(replayLessonValues(LESSON_SOURCE,3,{status:'result',...values}),null);
assert.equal(replayLessonValues(LESSON_SOURCE+'\n',4,{status:'result',...values}),null);

// Same fd5 trace I/O cap, independent of stdout. No new descriptor or output path.
const memory=new WebAssembly.Memory({initial:1,maximum:1}),view=new DataView(memory.buffer);
view.setUint32(0,16,true);view.setUint32(4,1024,true);
let used=0,reached=0,truncated=false;
const host={inst:{exports:{memory}},wasiImport:{fd_write:()=>{reached++;return 0}}};
const {imports}=createImportPolicy(host,[{name:'fd_write'}],{outputBytes:()=>0,onTruncated:()=>{},
 traceBytes:()=>used,traceEnabled:true,onTraceTruncated:()=>{truncated=true}});
assert.equal(imports.fd_write(5,0,1,8),0);assert.equal(reached,1);
used=1;assert.equal(imports.fd_write(5,0,1,8),wasi.ERRNO_NOSPC);assert.equal(reached,1);assert.ok(truncated);
assert.equal(imports.fd_write(6,0,1,8),wasi.ERRNO_NOTCAPABLE);
await assert.rejects(runGuest(new ArrayBuffer(LIMITS.archiveBytes),{...input,source:'print(1)'}),/Invalid input/);
console.log('Fixed value trace: source/mode/tuple/range/packet and frame validation, unchanged fd5 cap PASS');

// Full native comparison against the rebuilt pinned runtime when present.
const fs=await import('node:fs');
if(fs.existsSync('python.zip')){
 const {nativeLessonOracle,arithmeticLessonOracle}=await import('./lesson-native-oracle.mjs');
 const oracle=process.env.NATIVE_PYTHON?nativeLessonOracle:arithmeticLessonOracle;
 const bytes=fs.readFileSync('python.zip'),raw=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
 // CI deliberately has no guest archive; local guest results are actual.
 for(const n of [0,4,100]){
  const exactInput={...input,n},reference=oracle(n);
  const guest=await runGuest(raw,exactInput);
  assert.ok(validGuestResult(guest,exactInput));
  assert.deepEqual(guest.lessonValues,reference.events.slice(0,LESSON_VALUES_LIMIT));
  assert.equal(guest.traceTruncated,reference.events.length>LESSON_VALUES_LIMIT);
  assert.equal(guest.output,reference.output);
  assert.ok(guest.maxBlocked);
 }
 const old=await runGuest(raw,{...input,trace:true});
 assert.ok(validGuestResult(old,{...input,trace:true}));
 assert.deepEqual(old.trace,oracle(4).events.map(x=>x[0]));
 assert.ok(!Object.hasOwn(old,'lessonValues'));
 console.log('Actual pinned guest vs independent '+(process.env.NATIVE_PYTHON?'native and arithmetic':'arithmetic (no native helper supplied)')+' value/line-only oracles, n=0,4,100 PASS');
}else console.log('No local artifact: fixed value-trace guest oracle not run');
