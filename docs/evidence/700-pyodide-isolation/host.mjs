import {RUNNER} from '/config.mjs';
import {LIMITS,validRun,validResult,exact,failure} from '/protocol.mjs';
const $=id=>document.getElementById(id);
let active, trace=[], step=0, lastResult;
function showTrace(){
  const event=trace[step];
  $('position').textContent=event?'Step '+(step+1)+'/'+trace.length+' — line '+event.line:'No trace';
  $('locals').textContent=event?JSON.stringify(event.locals,null,2):'';
  $('prev').disabled=step===0;$('next').disabled=step+1>=trace.length;
}
function lifecycle(input){
  const id=crypto.randomUUID(),data={kind:'run',id,...input};
  if(!validRun(data))return Promise.resolve(failure(id,'error','Invalid typed input or budget'));
  if(active)return Promise.resolve(failure(id,'error','One run at a time'));
  return new Promise(resolve=>{
    const frame=document.createElement('iframe');
    frame.hidden=true;frame.sandbox='allow-scripts allow-same-origin';frame.referrerPolicy='no-referrer';frame.src=RUNNER+'/';
    let phase='frame',timer,stopTimer,messages=0;
    const finish=result=>{
      if(active?.id!==id)return;
      clearTimeout(timer);clearTimeout(stopTimer);removeEventListener('message',message);frame.remove();active=undefined;resolve(result);
    };
    const message=e=>{
      if(e.origin!==RUNNER||e.source!==frame.contentWindow)return;
      const x=e.data;
      if(++messages>3){finish(failure(id,'error','Runner message quota'));return;}
      if(phase==='frame'&&exact(x,['kind'])&&x.kind==='frame-ready'){
        phase='run';frame.contentWindow.postMessage(data,RUNNER);return;
      }
      if(phase==='run'&&exact(x,['kind','id'])&&x.kind==='evaluating'&&x.id===id){
        if($('status').textContent!=='Stopping')$('status').textContent='Running';return;
      }
      if(validResult(x)&&x.id===id&&(phase==='run'||(phase==='stop'&&x.status==='stopped')))finish(x);
    };
    const stop=()=>{
      if(phase==='stop')return;
      if(phase==='frame'){finish(failure(id,'stopped','Stopped during startup'));return;}
      phase='stop';frame.contentWindow.postMessage({kind:'stop',id},RUNNER);
      stopTimer=setTimeout(()=>finish(failure(id,'stopped','Host removed runner')),250);
    };
    active={id,stop};addEventListener('message',message);timer=setTimeout(()=>finish(failure(id,'timeout','Host absolute deadline')),LIMITS.absoluteMs);
    document.body.append(frame);
  });
}
async function runUi(){
  if(active)return;
  $('run').disabled=true;$('stop').disabled=false;$('status').textContent='Starting';$('output').textContent='';trace=[];step=0;showTrace();
  const result=await lifecycle({source:$('source').value,n:Number($('n').value),fixture:$('fixture').value,trace:$('trace').checked,probe:false});
  lastResult=result;$('status').textContent=result.status;$('output').textContent=result.output+(result.error?'\n'+result.error:'')+(result.truncated?'\n[Output truncated]':'');
  trace=result.trace;step=0;showTrace();$('run').disabled=false;$('stop').disabled=true;
}
$('run').onclick=runUi;$('stop').onclick=()=>{$('status').textContent='Stopping';active?.stop()};
$('reset').onclick=()=>{if(active)return;lastResult=undefined;trace=[];step=0;$('output').textContent='';$('status').textContent='Idle';showTrace()};
$('prev').onclick=()=>{step=Math.max(0,step-1);showTrace()};$('next').onclick=()=>{step=Math.min(trace.length-1,step+1);showTrace()};
// Only the local public research harness imports this test surface; no production integration.
window.research={run:lifecycle,stop:()=>active?.stop(),last:()=>lastResult};
