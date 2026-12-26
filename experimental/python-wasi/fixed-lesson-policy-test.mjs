import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import packageMetadata from './package.json' with {type:'json'};
import artifact from './artifact.json' with {type:'json'};
import {POLICY,describeRelease,expectedFrameCSP,createFixedLessonPolicy,acceptFixedLessonInput} from './fixed-lesson-policy.mjs';
import {LESSON_SOURCE,LESSON_VALUES_MODE} from './lesson-values.mjs';

// Synthetic descriptor metadata only. These are not runnable artifacts and no
// archive/worker/frame is loaded, served, fetched or executed.
const parentOrigin='http://localhost:12345',assetOrigin='http://127.0.0.1:23456';
const inlineScriptSHA256='c'.repeat(64);
const manifest={
 policy:POLICY,lessonSourceSHA256:createHash('sha256').update(LESSON_SOURCE).digest('hex'),parentOrigin,assetOrigin,
 archive:{bytes:artifact.archiveBytes,sha256:artifact.sha256},
 worker:{bytes:22,sha256:'a'.repeat(64)},
 frame:{bytes:33,sha256:'b'.repeat(64),inlineScriptSHA256,csp:expectedFrameCSP(parentOrigin,inlineScriptSHA256)}
};
const release=describeRelease(manifest),pin=release.releaseId;
// Independently reproduced with Python hashlib + compact ordered JSON.
assert.equal(pin,'0a566ee911d33f8cc3fcd4d7e011d4e1cde0a0f415b15a1c30d4e77f4fd55567');
assert.equal(describeRelease(release.manifest).releaseId,pin);
assert.equal(release.assetBase,assetOrigin+'/immutable/fixed-python/'+pin+'/');
assert.equal(release.assets.archive.url,release.assetBase+'python.zip');
assert.equal(release.assets.worker.url,release.assetBase+'worker.js');
assert.equal(release.assets.frame.url,release.assetBase+'frame.html');
assert.equal(release.assets.archive.encoding,'identity');
assert.equal(release.assets.frame.contentType,'text/html');
assert.equal(release.assets.frame.csp,manifest.frame.csp);
assert.ok(release.manifest.frame.csp.includes("connect-src 'none'"));
assert.ok(release.manifest.frame.csp.endsWith('frame-ancestors '+parentOrigin));
// Serialization is defined across reordered own fields, even null-prototype.
const reordered=Object.assign(Object.create(null),Object.fromEntries(Object.entries(manifest).reverse()));
reordered.frame=Object.fromEntries(Object.entries(manifest.frame).reverse());
assert.equal(describeRelease(reordered).releaseId,pin);

const enable=(m=manifest,expectedReleaseId=pin,where=parentOrigin)=>createFixedLessonPolicy({enabled:true,manifest:m,expectedReleaseId},where);
assert.equal(createFixedLessonPolicy(),null);
let reads=0;
assert.ok(packageMetadata.private);
assert.ok(!Object.keys(packageMetadata.exports).some(name=>name.includes('fixed-lesson')));
assert.ok(!packageMetadata.files.some(name=>name.includes('fixed-lesson')));
assert.equal(createFixedLessonPolicy({enabled:false,get manifest(){reads++;throw Error('read');}}),null);
assert.equal(createFixedLessonPolicy({get enabled(){reads++;return true;}}),null);
assert.equal(reads,0);
const policy=enable();
for(let n=0;n<=100;n++){
 const plan=policy.planLesson(n);
 assert.equal(plan.releaseId,pin);
 assert.deepEqual(plan.input,{source:LESSON_SOURCE,fixture:'',n,trace:LESSON_VALUES_MODE});
 assert.deepEqual(acceptFixedLessonInput(plan.input),plan.input);
 assert.ok(Object.isFrozen(plan)&&Object.isFrozen(plan.input));
}
for(const n of [-1,101,1.5,NaN,Infinity,'4',null,undefined,{},[4],4n]){
 assert.throws(()=>policy.planLesson(n));
 assert.equal(acceptFixedLessonInput({...policy.planLesson(4).input,n}),null);
}
assert.throws(()=>policy.planLesson(4,'source'));
const input=policy.planLesson(4).input;
for(const invalid of [{...input,source:'print(4)'},{...input,fixture:'4\n'},{...input,trace:true},{...input,url:'x'}])
 assert.equal(acceptFixedLessonInput(invalid),null);
assert.equal(acceptFixedLessonInput(Object.defineProperty({...input},'n',{get(){reads++;return 4}})),null);
assert.equal(reads,0);
assert.equal(policy.planLesson(-0).input.n,0);
assert.ok(Object.isFrozen(policy)&&Object.isFrozen(release.manifest)&&Object.isFrozen(release.assets.frame));

const mutate=fn=>{const m=structuredClone(manifest);fn(m);return m;};
for(const m of [
 mutate(m=>m.policy='other'),mutate(m=>m.lessonSourceSHA256='a'.repeat(64)),mutate(m=>m.worker.bytes=0),mutate(m=>m.worker.bytes=200001),
 mutate(m=>m.frame.bytes=100001),mutate(m=>m.archive.bytes++),mutate(m=>m.archive.sha256='d'.repeat(64)),
 mutate(m=>m.worker.sha256='ABC'),mutate(m=>m.worker.sha256+='\n'),mutate(m=>m.frame.csp+="; img-src *"),
 mutate(m=>m.frame.inlineScriptSHA256='d'.repeat(64)),mutate(m=>m.assetOrigin='https://127.0.0.1:23456'),
 mutate(m=>m.assetOrigin='http://127.0.0.1:23456/path'),mutate(m=>m.assetOrigin='http://127.0.0.1:23456?x'),
 mutate(m=>m.assetOrigin='http://127.1:23456'),mutate(m=>m.assetOrigin='http://127.0.0.1:12345'),
 mutate(m=>m.parentOrigin='http://127.0.0.1:12345'),mutate(m=>m.parentOrigin='https://localhost:12345'),
 mutate(m=>m.parentOrigin='http://localhost:80'),mutate(m=>m.assetOrigin='http://user@127.0.0.1:23456'),
 mutate(m=>m.assetOrigin='http://localhost:23456'),mutate(m=>m.parentOrigin='https://example.invalid'),
 mutate(m=>m.releaseId=pin),mutate(m=>m.worker.url='https://example.invalid'),
 Object.defineProperty(mutate(()=>{}),'hidden',{value:1}),{...manifest,[Symbol()]:0},
])assert.throws(()=>describeRelease(m));
const getter=mutate(()=>{});Object.defineProperty(getter.worker,'sha256',{get(){reads++;return 'a'.repeat(64)}});
assert.throws(()=>describeRelease(getter));assert.equal(reads,0);
assert.throws(()=>enable(manifest,'f'.repeat(64)));
assert.throws(()=>enable(manifest,pin,'http://localhost:12346'));
assert.throws(()=>createFixedLessonPolicy({enabled:true,manifest,expectedReleaseId:pin,url:'x'},parentOrigin));
for(const changed of [
 mutate(m=>m.worker.bytes++),mutate(m=>m.worker.sha256='d'.repeat(64)),
 mutate(m=>m.frame.bytes++),mutate(m=>m.frame.sha256='d'.repeat(64)),
 mutate(m=>{m.frame.inlineScriptSHA256='d'.repeat(64);m.frame.csp=expectedFrameCSP(parentOrigin,m.frame.inlineScriptSHA256)}),
 mutate(m=>{m.parentOrigin='http://localhost:45678';m.frame.csp=expectedFrameCSP(m.parentOrigin,inlineScriptSHA256)}),
 mutate(m=>m.assetOrigin='http://127.0.0.1:34567'),
]){
 const next=describeRelease(changed);
 assert.notEqual(next.releaseId,pin);
 assert.notEqual(next.assetBase,release.assetBase);
 assert.throws(()=>enable(changed));
}
manifest.worker.bytes=99;
assert.equal(policy.release.assets.worker.bytes,22); // copied, not retained
assert.equal(policy.planLesson(4).releaseId,pin);
console.log('Fixed lesson policy: synthetic descriptors, 101 integer values, strict pins and copied immutable plan passed');
