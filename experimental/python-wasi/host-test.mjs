import assert from 'node:assert/strict';
import {createPythonRunner,validateConfig,readBounded,validFrameMessage} from './host.mjs';
import {LESSON_SOURCE,LESSON_VALUES_MODE} from './lesson-values.mjs';
import {DEDICATED_PATH,isDedicatedLoopback} from './dedicated-loopback.mjs';
const location={href:'https://example.test/page',origin:'https://example.test'};
const config={enabled:true,assetBase:'/python-assets/',workerSHA:'a'.repeat(64),frameSHA:'b'.repeat(64)};
assert.deepEqual(await createPythonRunner().run({source:'print(1)'}),{status:'disabled'});
assert.equal(validateConfig(config,location).base,'https://example.test/python-assets/');
for(const bad of ['https://other.test/','/path?query','/path#hash','/path','https://user@example.test/','javascript:alert(1)'])assert.throws(()=>validateConfig({...config,assetBase:bad},location));
assert.throws(()=>validateConfig({...config,workerSHA:'bad'},location));
const host='http://localhost:1234',asset='http://127.0.0.1:4321'+DEDICATED_PATH;
const local={origin:host,href:host+'/lesson'};
assert.equal(isDedicatedLoopback(host,asset),true);
assert.equal(validateConfig({...config,assetBase:asset,dedicatedLoopback:true},local).dedicated,true);
assert.throws(()=>validateConfig({...config,assetBase:asset},local));
for(const bad of ['http://127.0.0.1:1234'+DEDICATED_PATH,'http://localhost:4321'+DEDICATED_PATH,'https://127.0.0.1:4321'+DEDICATED_PATH,asset+'?q=1',asset+'?',asset+'#x',asset+'extra',asset+'./','http://127.0.0.1:4321/../'+DEDICATED_PATH.slice(1),'http://user@127.0.0.1:4321'+DEDICATED_PATH])assert.throws(()=>validateConfig({...config,assetBase:bad,dedicatedLoopback:true},local));
assert.throws(()=>validateConfig({...config,assetBase:asset,dedicatedLoopback:true},location));
await assert.rejects(readBounded(new Response(Uint8Array.of(1),{headers:{'content-length':'1','content-encoding':'identity','content-type':'text/javascript'}}),2,1,{dedicated:true,contentType:'text/javascript'}),/contract/);

assert.deepEqual(await readBounded(new Response(Uint8Array.of(1,2)),4,2),Uint8Array.of(1,2));
await assert.rejects(readBounded(new Response(Uint8Array.of(1,2,3)),2),/limit/);
await assert.rejects(readBounded(new Response(Uint8Array.of(1)),4,2),/size/);
await assert.rejects(readBounded(new Response(Uint8Array.of(1),{headers:{'content-length':'100000'}}),4),/size/);
let cancelled=false;
const stream=new ReadableStream({start(c){c.enqueue(Uint8Array.of(1,2));c.enqueue(Uint8Array.of(3,4));},cancel(){cancelled=true}});
await assert.rejects(readBounded(new Response(stream),3),/limit/);assert.equal(cancelled,true);
await assert.rejects(readBounded(new Response(Uint8Array.of(1),{headers:{'content-encoding':'gzip'}}),4),/identity encoding/);
assert.deepEqual(await readBounded(new Response(Uint8Array.of(1),{headers:{'content-encoding':'identity'}}),4,1),Uint8Array.of(1));
await assert.rejects(readBounded(new Response(null,{status:404}),4),/unavailable/);
assert.ok(validFrameMessage({id:'x',status:'running'},'x','startup'));
assert.equal(validFrameMessage({id:'x',status:'running'},'x','executing'),false);
assert.equal(validFrameMessage({id:'x',status:'running',other:1},'x','startup'),false);
assert.equal(validFrameMessage({id:'y',status:'stopped'},'x','startup'),false);
assert.equal(validFrameMessage({id:'x',status:'error',error:'x'.repeat(513)},'x','startup'),false);
assert.ok(validFrameMessage({id:'x',status:'timeout',phase:'worker'},'x','executing'));
assert.equal(validFrameMessage({id:'x',status:'timeout',phase:'other'},'x','executing'),false);
assert.equal(validFrameMessage({id:'x',status:'timeout',phase:'worker'},'x','startup'),false);
// Host boundary: invalid JS shapes must return invalid before any asset fetch.
const oldLocation=Object.getOwnPropertyDescriptor(globalThis,'location'),oldFetch=globalThis.fetch;
let fetched=0,read=0;
try{
 Object.defineProperty(globalThis,'location',{configurable:true,value:local});
 globalThis.fetch=()=>{fetched++;throw Error('unexpected fetch')};
 const runner=createPythonRunner({...config,assetBase:asset,dedicatedLoopback:true});
 const input={source:LESSON_SOURCE,fixture:'',n:4,trace:LESSON_VALUES_MODE};
 for(const bad of [Object.defineProperty({...input,names:['total']},'trace',{enumerable:false}),
  Object.defineProperty({...input},'names',{value:['total']}),{...input,[Symbol()]:true},
  Object.assign(Object.create({names:['total']}),input),
  Object.defineProperty({...input},'trace',{get(){read++;return LESSON_VALUES_MODE}}),
  new Proxy(input,{ownKeys(){throw Error('keys')}}),
  new Proxy(input,{getOwnPropertyDescriptor(){throw Error('descriptor')}})]){
  assert.deepEqual(await runner.run(bad),{status:'invalid'});
 }
 assert.equal(fetched,0);assert.equal(read,0);
}finally{
 globalThis.fetch=oldFetch;
 if(oldLocation)Object.defineProperty(globalThis,'location',oldLocation);else delete globalThis.location;
}
console.log('Default disabled, trusted config, bounded reads and phase/ID/shape checks PASS');
