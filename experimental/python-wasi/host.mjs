import {LIMITS,ARCHIVE_SHA,snapshotInput,validGuestResult,sha} from './limits.mjs';
import {isDedicatedLoopback} from './dedicated-loopback.mjs';
import {LESSON_VALUES_MODE} from './lesson-values.mjs';
const failure=()=>({status:'error',error:'Python runner unavailable or invalid'});
const digest=/^[0-9a-f]{64}$/;
// Assets are trusted application configuration, never document-controlled.
export function validateConfig(config,location){
  if(config?.enabled!==true)return null;
  if(typeof config.assetBase!=='string'||!digest.test(config.workerSHA??'')||!digest.test(config.frameSHA??''))throw Error('Invalid runtime manifest');
  const base=new URL(config.assetBase,location.href);
  const dedicated=config.dedicatedLoopback===true;
  if((dedicated?!isDedicatedLoopback(location.origin,config.assetBase):base.origin!==location.origin)||base.username||base.password||base.search||base.hash||!base.pathname.endsWith('/')||
    !(base.protocol==='https:'||(base.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(base.hostname))))throw Error('Invalid trusted asset base');
  return {base:base.href,workerSHA:config.workerSHA,frameSHA:config.frameSHA,dedicated};
}
// No response.arrayBuffer()/text(): bound stream copies even if Content-Length is absent or false.
export async function readBounded(response,max,exact,{dedicated=false,contentType}={}){
  if(!response.ok||!response.body)throw Error('Asset unavailable');
  const encoding=response.headers.get('content-encoding');
  if(encoding!==null&&encoding.toLowerCase().trim()!=='identity')throw Error('Runtime assets require identity encoding');
  const length=response.headers.get('content-length');
  // A cross-origin response can hide non-safelisted headers. In the dedicated
  // fixture require explicit exposed identity encoding and a known byte count.
  if(dedicated&&(response.type!=='cors'||encoding?.toLowerCase().trim()!=='identity'||length===null||
    response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!==contentType))throw Error('Dedicated asset response contract mismatch');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max||(exact!==undefined&&Number(length)!==exact)))throw Error('Unexpected asset size');
  const reader=response.body.getReader(),out=new Uint8Array(max);let total=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;
      if(!(value instanceof Uint8Array)||value.length>max-total)throw Error('Asset limit exceeded');
      out.set(value,total);total+=value.length}
    if((exact!==undefined&&total!==exact)||(dedicated&&total!==Number(length)))throw Error('Unexpected asset size');
    return out.slice(0,total);
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
const own=(r,keys)=>r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k));
export function validFrameMessage(r,id,phase,input){
  if(r?.id!==id)return false;
  if(r.status==='running')return phase==='startup'&&own(r,['id','status']);
  if(r.status==='result')return phase==='executing'&&own(r,['id','status','result'])&&validGuestResult(r.result,input);
  if(r.status==='timeout')return own(r,['id','status','phase'])&&r.phase===(phase==='startup'?'startup':'worker');
  if(r.status==='stopped')return own(r,['id','status']);
  return r.status==='error'&&own(r,['id','status','error'])&&typeof r.error==='string'&&r.error.length<=512;
}
let current; // one active interpreter per page, across all explicit runner instances
export function createPythonRunner(config={}){
  const trusted=validateConfig(config,globalThis.location??{href:'https://disabled.invalid/',origin:'https://disabled.invalid'});
  let cache,active;
  async function run(input,{signal,onRunning}={}){
    if(!trusted)return {status:'disabled'};
    if(current)return {status:'invalid'};
    const fixedInput=snapshotInput(input);
    if(current||!fixedInput||(fixedInput.trace===LESSON_VALUES_MODE&&!trusted.dedicated))return {status:'invalid'};
    if(signal?.aborted)return {status:'stopped'};
    const id=crypto.randomUUID();
    return new Promise(resolve=>{
      let frame,port,deadline,stopTimer,phase='startup',messages=0,settled=false,stopping=false;
      const abort=new AbortController();
      const finish=result=>{
        if(settled)return;settled=true;clearTimeout(deadline);clearTimeout(stopTimer);abort.abort();signal?.removeEventListener('abort',stop);
        removeEventListener('message',ready);port?.close();frame?.remove();active=undefined;if(current===id)current=undefined;resolve(result);
      };
      const stop=()=>{if(settled||stopping)return;stopping=true;abort.abort();if(port){try{port.postMessage({kind:'stop',id});stopTimer=setTimeout(()=>finish({status:'stopped'}),250)}catch{finish({status:'stopped'})}}else finish({status:'stopped'})};
      const ready=e=>{
        if(e.origin!=='null'||e.source!==frame?.contentWindow||!own(e.data,['kind','id'])||e.data.kind!=='opaque-ready'||e.data.id!==id||port)return;
        try{
          const channel=new MessageChannel();port=channel.port1;
          port.onmessageerror=()=>finish(failure());
          port.onmessage=ev=>{
            const r=ev.data;if(++messages>2||!validFrameMessage(r,id,phase,fixedInput)){finish(failure());return}
            if(stopping){if(r.status==='stopped')finish({status:'stopped'});return}
            if(r.status==='running'){phase='executing';try{onRunning?.()}catch{finish(failure())};return}
            if(r.status==='result'){if(!fixedInput.trace&&(r.result.trace.length||r.result.traceTruncated)){finish(failure());return}finish({status:'result',...r.result});return}
            finish(r.status==='timeout'?{status:'timeout',phase:r.phase}:r.status==='stopped'?{status:'stopped'}:failure());
          };
          const bytes=cache.archive.slice(0);
          frame.contentWindow.postMessage({id,archive:bytes,code:cache.code,input:fixedInput},'*',[bytes,channel.port2]);
        }catch{finish(failure())}
      };
      active={stop};current=id;signal?.addEventListener('abort',stop,{once:true});addEventListener('message',ready);
      deadline=setTimeout(()=>finish({status:'timeout',phase:'absolute'}),LIMITS.absoluteMs);
      (async()=>{
        if(!cache){
          const get=(path,max,contentType,exact)=>fetch(new URL(path,trusted.base),{mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal}).then(r=>readBounded(r,max,exact,{dedicated:trusted.dedicated,contentType}));
          const [bytes,worker,frameBytes]=await Promise.all([
            get('python.zip',LIMITS.archiveBytes,'application/zip',LIMITS.archiveBytes),get('worker.js',200000,'text/javascript'),get('frame.html',100000,'text/html')]);
          if(await sha(bytes)!==ARCHIVE_SHA||await sha(worker)!==trusted.workerSHA||await sha(frameBytes)!==trusted.frameSHA)throw Error('Asset digest mismatch');
          if(settled||stopping)return;cache={archive:bytes.buffer,code:new TextDecoder('utf-8',{fatal:true}).decode(worker)};
        }
        if(settled||stopping)return;
        frame=document.createElement('iframe');frame.hidden=true;frame.sandbox='allow-scripts';frame.referrerPolicy='no-referrer';
        // Trusted immutable route MUST return the exact preflighted body
        // with hash-only CSP + response sandbox and never redirect. No user URL allowed.
        frame.src=new URL('frame.html#'+id,trusted.base).href;document.body.append(frame);
      })().catch(()=>finish(failure()));
    });
  }
  return Object.freeze({run,stop:()=>active?.stop(),dispose:()=>{active?.stop();cache=undefined}});
}
