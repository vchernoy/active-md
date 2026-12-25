import {createPythonRunner} from './host.mjs';
import config from '/config.mjs';
const runner=createPythonRunner(config),$=id=>document.getElementById(id);
$('run').onclick=async()=>{
 $('run').disabled=true;$('stop').disabled=false;$('status').textContent='Running';
 const r=await runner.run({source:$('source').value,n:Number($('n').value),fixture:$('fixture').value},{onRunning:()=>{$('status').textContent='Executing'}});
 $('status').textContent=r.status;$('output').textContent=(r.output??'')+(r.stderr??'')+(r.error??'');$('run').disabled=false;$('stop').disabled=true;
};
$('stop').onclick=()=>runner.stop();
window.research={run:(input,options)=>runner.run(input,options),stop:()=>runner.stop()};
