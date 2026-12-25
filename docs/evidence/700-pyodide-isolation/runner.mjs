import {HOST} from '/config.mjs';
import {assets,preloadNames} from '/assets.mjs';
import {LIMITS,exact,validRun,validResult,failure} from '/protocol.mjs';
let active,used=false;
const send=x=>parent.postMessage(x,HOST);
async function preload(signal){
  return Promise.all(preloadNames.map(async name=>{
    const [length,expected]=assets[name];
    const r=await fetch('/assets/'+name,{credentials:'omit',cache:'force-cache',signal});
    if(!r.ok)throw Error('Asset unavailable');
    const buffer=await r.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),n=>n.toString(16).padStart(2,'0')).join('');
    if(buffer.byteLength!==length||hash!==expected)throw Error('Pinned asset mismatch');
    return buffer;
  }));
}
function start(data){
  const id=data.id,controller=new AbortController();
  let worker,timer,finished=false,phase='starting',messages=0;
  const finish=result=>{
    if(finished)return;finished=true;clearTimeout(timer);controller.abort();worker?.terminate();active=undefined;send(result);
  };
  active={id,stop:()=>finish(failure(id,'stopped','Runner stopped'))};
  timer=setTimeout(()=>finish(failure(id,'timeout','Startup deadline')),LIMITS.startupMs);
  preload(controller.signal).then(buffers=>{
    if(finished)return;
    worker=new Worker('/worker.mjs',{type:'module'});
    worker.onerror=()=>finish(failure(id,'error','Worker error'));
    worker.onmessageerror=()=>finish(failure(id,'error','Worker message error'));
    worker.onmessage=e=>{
      const x=e.data;
      if(++messages>2){finish(failure(id,'error','Worker message quota'));return;}
      if(phase==='starting'&&exact(x,['kind','id'])&&x.kind==='ready'&&x.id===id){
        phase='running';clearTimeout(timer);timer=setTimeout(()=>finish(failure(id,'timeout','Execution deadline')),LIMITS.runMs);
        send({kind:'evaluating',id});worker.postMessage({kind:'execute',id});
      }else if((phase==='starting'||phase==='running')&&validResult(x)&&x.id===id)finish(x);
      else finish(failure(id,'error','Invalid worker message'));
    };
    worker.postMessage({data,buffers,hostOrigin:HOST},buffers);
  }).catch(()=>finish(failure(id,'error','Bootstrap failed')));
}
addEventListener('message',e=>{
  if(e.origin!==HOST||e.source!==parent)return;
  if(active&&exact(e.data,['kind','id'])&&e.data.kind==='stop'&&e.data.id===active.id)active.stop();
  else if(!used&&validRun(e.data)){used=true;start(e.data);}
});
send({kind:'frame-ready'});
