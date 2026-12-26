import {sha256} from '@noble/hashes/sha2.js';
import {LIMITS,validInput,validGuestResult} from './limits.mjs';
import {LESSON_VALUES_MODE} from './lesson-values.mjs';
import {isDedicatedLoopback} from './dedicated-loopback.mjs';
// The local server injects fixed HOST and WORKER_SHA before hashing this entire script into CSP.
const id=location.hash.slice(1);
if(origin!=='null'||! /^[0-9a-f-]{36}$/.test(id))throw Error('Invalid opaque frame');
let used=false;
addEventListener('message',async e=>{
  if(used||e.source!==parent||e.origin!==HOST||e.data?.id!==id||e.ports.length!==1)return;
  used=true;
  const port=e.ports[0],{archive,code,input}=e.data;
  let child,timer,done=false,messages=0;
  const finish=(value)=>{
    if(done)return;done=true;clearTimeout(timer);child?.terminate();port.postMessage({id,...value});port.close();
  };
  port.onmessage=ev=>{if(ev.data?.kind==='stop'&&ev.data.id===id)finish({status:'stopped'})};
  try{
    if(Object.keys(e.data).length!==4||!validInput(input)||!(archive instanceof ArrayBuffer)||archive.byteLength!==LIMITS.archiveBytes||typeof code!=='string'||code.length>200000||
      typeof input?.source!=='string'||new TextEncoder().encode(input.source).length>8192||
      typeof input.fixture!=='string'||new TextEncoder().encode(input.fixture).length>2048||
      !Number.isSafeInteger(input.n)||input.n<0||input.n>100)throw Error('Invalid transfer');
    if(input.trace===LESSON_VALUES_MODE&&!isDedicatedLoopback(HOST,new URL('.',location.href).href))throw Error('Value trace requires dedicated lesson origin');
    const digest=Array.from(sha256(new TextEncoder().encode(code)),n=>n.toString(16).padStart(2,'0')).join('');
    if(digest!==WORKER_SHA)throw Error('Trusted Worker bundle digest mismatch');
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    try{child=new Worker(url)}finally{URL.revokeObjectURL(url)}
    let phase='startup';
    timer=setTimeout(()=>finish({status:'timeout',phase:'startup'}),12000);
    child.onerror=()=>finish({status:'error',error:'Opaque Worker error'});
    child.onmessageerror=()=>finish({status:'error',error:'Worker message error'});
    child.onmessage=ev=>{
      const x=ev.data;
      if(++messages>2||x?.id!==id){finish({status:'error',error:'Worker protocol violation'});return}
      if(phase==='startup'&&x.kind==='ready'){
        phase='executing';clearTimeout(timer);timer=setTimeout(()=>finish({status:'timeout',phase:'worker'}),3000);port.postMessage({id,status:'running'});return;
      }
      if(x.kind==='failure'){finish({status:'error',error:'Guest execution failed'});return}
      const r=x.result;
      if(phase!=='executing'||x.kind!=='result'||!validGuestResult(r,input)) {
        finish({status:'error',error:'Invalid Worker result'});return;
      }
      finish({status:'result',result:r});
    };
    child.postMessage({id,archive,input},[archive]);
  }catch(e){finish({status:'error',error:String(e).slice(0,512)})}
});
parent.postMessage({kind:'opaque-ready',id},HOST);
