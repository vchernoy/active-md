// Policy-only prototype: this file is not packed, served or imported by any
// runner. No transport, filesystem, network or Python execution capability.
import {createHash} from 'node:crypto';
import artifact from './artifact.json' with {type:'json'};
import {LESSON_SOURCE,LESSON_VALUES_MODE} from './lesson-values.mjs';

export const POLICY='fixed-sum-lesson-v1';
const sha256=/^[0-9a-f]{64}$/;
const hash=value=>createHash('sha256').update(value).digest('hex');
const fail=()=>{throw Error('Invalid fixed lesson policy')};

// Copy exact own enumerable data fields; do not invoke getters, accept extra
// fields or retain an input object's identity after validation.
function fields(value,keys){
 if(!value||typeof value!=='object'||Array.isArray(value))fail();
 const proto=Object.getPrototypeOf(value);
 if(proto!==Object.prototype&&proto!==null)fail();
 const own=Reflect.ownKeys(value);
 if(own.length!==keys.length||!keys.every(key=>own.includes(key)))fail();
 return Object.fromEntries(keys.map(key=>{
  const d=Object.getOwnPropertyDescriptor(value,key);
  if(!d?.enumerable||!Object.hasOwn(d,'value'))fail();
  return [key,d.value];
 }));
}
function origin(value,hostname){
 if(typeof value!=='string'||value.length>64)fail();
 const url=new URL(value);
 if(url.origin!==value||url.protocol!=='http:'||url.hostname!==hostname||!url.port)fail();
 return url;
}
function digest(value){
 if(typeof value!=='string'||value.length!==64||!sha256.test(value))fail();
 return value;
}
function descriptor(value,max,exact){
 const {bytes,sha256}=fields(value,['bytes','sha256']);
 if(!Number.isSafeInteger(bytes)||bytes<1||bytes>max||(exact&&
     (bytes!==exact.bytes||sha256!==exact.sha256)))fail();
 return Object.freeze({bytes,sha256:digest(sha256)});
}
export function expectedFrameCSP(parentOrigin,inlineScriptSHA256){
 origin(parentOrigin,'localhost');
 const scriptHash=Buffer.from(digest(inlineScriptSHA256),'hex').toString('base64');
 return "default-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; "+
  "sandbox allow-scripts; script-src 'sha256-"+scriptHash+"' 'wasm-unsafe-eval'; "+
  "connect-src 'none'; worker-src blob:; frame-src 'none'; frame-ancestors "+parentOrigin;
}

// Manifest identity includes all three exact byte counts and digests, the
// origins, fixed lesson/policy version, and exact frame navigation CSP. It is
// NOT a signature or independent provenance evidence. The manifest contains no
// derived URL or release ID, so the hash has no self-reference.
export function describeRelease(value){
 const m=fields(value,['policy','lessonSourceSHA256','parentOrigin','assetOrigin','archive','worker','frame']);
 if(m.policy!==POLICY||m.lessonSourceSHA256!==hash(LESSON_SOURCE))fail();
 const parent=origin(m.parentOrigin,'localhost'),asset=origin(m.assetOrigin,'127.0.0.1');
 if(parent.port===asset.port)fail();
 const fixedArchive=descriptor(m.archive,artifact.archiveBytes,{bytes:artifact.archiveBytes,sha256:artifact.sha256});
 const worker=descriptor(m.worker,200000);
 const f=fields(m.frame,['bytes','sha256','inlineScriptSHA256','csp']);
 const body=descriptor({bytes:f.bytes,sha256:f.sha256},100000);
 const inlineScriptSHA256=digest(f.inlineScriptSHA256);
 if(f.csp!==expectedFrameCSP(m.parentOrigin,inlineScriptSHA256))fail();
 const frame=Object.freeze({...body,inlineScriptSHA256,csp:f.csp});
 const manifest=Object.freeze({policy:POLICY,lessonSourceSHA256:m.lessonSourceSHA256,parentOrigin:m.parentOrigin,assetOrigin:m.assetOrigin,
  archive:fixedArchive,worker,frame});
 // Canonical fixed field ordering and JSON encoding, independent of incoming
 // object key order. The route is a distinct proposed namespace; the existing
 // archive-keyed research runner cannot consume it.
 const canonical=JSON.stringify(manifest);
 const releaseId=hash(canonical);
 const assetBase=manifest.assetOrigin+'/immutable/fixed-python/'+releaseId+'/';
 const assets=Object.freeze({
  archive:Object.freeze({...fixedArchive,url:assetBase+'python.zip',contentType:'application/zip',encoding:'identity'}),
  worker:Object.freeze({...worker,url:assetBase+'worker.js',contentType:'text/javascript',encoding:'identity'}),
  frame:Object.freeze({...frame,url:assetBase+'frame.html',contentType:'text/html',encoding:'identity'}),
 });
 return Object.freeze({manifest,releaseId,assetBase,assets});
}
function validN(n){return Number.isSafeInteger(n)&&n>=0&&n<=100;}
export function fixedLessonInput(n){
 if(!validN(n))fail();
 return Object.freeze({source:LESSON_SOURCE,fixture:'',n:n===0?0:n,trace:LESSON_VALUES_MODE});
}
// Candidate checks for each future transport boundary. No generic superset
// and no reader-controlled source/fixture/trace fields beyond this exact tuple.
export function acceptFixedLessonInput(value){
 try{
  const input=fields(value,['source','fixture','n','trace']);
  if(input.source!==LESSON_SOURCE||input.fixture!==''||input.trace!==LESSON_VALUES_MODE)return null;
  return fixedLessonInput(input.n);
 }catch{return null;}
}

// Trusted host config is separate from reader n. This only returns an immutable
// request plan; no transport is accepted or invoked. An independently trusted
// pin (not the incoming manifest's own self-reported digest) is required.
export function createFixedLessonPolicy(config,locationOrigin){
 const flag=config&&Object.getOwnPropertyDescriptor(config,'enabled');
 if(!flag?.enumerable||!Object.hasOwn(flag,'value')||flag.value!==true)return null;
 const options=fields(config,['enabled','manifest','expectedReleaseId']);
 if(options.enabled!==true)fail();
 const release=describeRelease(options.manifest);
 if(digest(options.expectedReleaseId)!==release.releaseId||locationOrigin!==release.manifest.parentOrigin)fail();
 return Object.freeze({
  release,
  planLesson(n){
   if(arguments.length!==1)fail();
   return Object.freeze({releaseId:release.releaseId,input:fixedLessonInput(n)});
  }
 });
}
