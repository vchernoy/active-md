import {LIMITS,ARCHIVE_SHA,validInput,validGuestResult,sha} from './limits.mjs';
import {WORKER_SHA} from '/config.mjs';
const $=id=>document.getElementById(id);
let active,archive,code;
async function run(input,{probe=false}={}){
  if(active||!validInput(input))return {status:'invalid'};
  const id=crypto.randomUUID();
  return new Promise(resolve=>{
    let frame,port,deadline,stopTimer,stopping=false,messages=0;
    const abort=new AbortController();
    const finish=result=>{
      if(active?.id!==id)return;
      clearTimeout(deadline);clearTimeout(stopTimer);abort.abort();removeEventListener('message',ready);port?.close();frame?.remove();active=undefined;resolve(result);
    };
    const stop=()=>{
      if(stopping)return;stopping=true;
      if(port){port.postMessage({kind:'stop',id});stopTimer=setTimeout(()=>finish({status:'stopped'}),250)}
      else finish({status:'stopped'});
    };
    const ready=e=>{
      if(e.origin!=='null'||e.source!==frame?.contentWindow||e.data?.kind!=='opaque-ready'||e.data.id!==id||port)return;
      const channel=new MessageChannel();port=channel.port1;
      port.onmessage=ev=>{
        const r=ev.data;
        if(++messages>2||r?.id!==id){finish({status:'error',error:'Opaque frame protocol violation'});return}
        if(r.status==='running'){$('status').textContent='Executing';return}
        if(stopping&&r.status!=='stopped')return;
        if(r.status==='result'){
          if(!validGuestResult(r.result)){finish({status:'error',error:'Invalid result'});return}
          finish({status:'result',...r.result});return;
        }else if(!['error','timeout','stopped'].includes(r.status)){finish({status:'error',error:'Invalid status'});return}
        finish({status:r.status,phase:r.phase, error:typeof r.error==='string'?r.error.slice(0,512):''});
      };
      const bytes=archive.slice(0);
      // Opaque target cannot use a literal origin; fixed hash-CSP frame, exact window+nonce,
      // transferable capability port and no secrets. Production still needs navigation/lifecycle review.
      frame.contentWindow.postMessage({id,archive:bytes,code,input,probe},'*',[bytes,channel.port2]);
    };
    active={id,stop};addEventListener('message',ready);
    deadline=setTimeout(()=>finish({status:'timeout',phase:'absolute'}),LIMITS.absoluteMs);
    (async()=>{
      if(!archive||!code){
        const [ar,js]=await Promise.all([fetch('/python.zip',{credentials:'omit',signal:abort.signal}),fetch('/worker-bundle.js',{credentials:'omit',signal:abort.signal})]);
        if(!ar.ok||!js.ok)throw Error('Artifact unavailable');
        const [bytes,text]=await Promise.all([ar.arrayBuffer(),js.text()]);
        if(bytes.byteLength!==LIMITS.archiveBytes||await sha(bytes)!==ARCHIVE_SHA||await sha(new TextEncoder().encode(text))!==WORKER_SHA)throw Error('Pinned artifact digest mismatch');
        archive=bytes;code=text;
      }
      if(active?.id!==id)return;
      frame=document.createElement('iframe');frame.hidden=true;frame.sandbox='allow-scripts';frame.referrerPolicy='no-referrer';frame.src='/frame.html#'+id;document.body.append(frame);
    })().catch(e=>finish({status:'error',error:String(e).slice(0,512)}));
  });
}
$('run').onclick=async()=>{
  $('run').disabled=true;$('stop').disabled=false;$('status').textContent='Running';
  const r=await run({source:$('source').value,n:Number($('n').value),fixture:$('fixture').value});
  $('status').textContent=r.status;$('output').textContent=(r.output??'')+(r.stderr??'')+(r.error??'');$('run').disabled=false;$('stop').disabled=true;
};
$('stop').onclick=()=>active?.stop();
window.research={run,stop:()=>active?.stop()};
