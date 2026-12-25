// Synthetic fixture only. No static package import, no asset fetch on page load.
const $=id=>document.getElementById(id);let runner,controller;
async function getRunner(){
 if(!runner){
  const [{createPythonRunner},{default:config}]=await Promise.all([import('/runner.mjs'),import('/config.mjs')]);
  runner=createPythonRunner(config);
 }
 return runner;
}
$('run').onclick=async()=>{
 controller=new AbortController();
 $('run').disabled=true;$('stop').disabled=false;$('status').textContent='Loading';
 try{
  const r=await (await getRunner()).run({source:$('source').value,n:Number($('n').value),fixture:$('fixture').value},{signal:controller.signal,onRunning:()=>{$('status').textContent='Executing'}});
  $('status').textContent=r.status;$('output').textContent=(r.output??'')+(r.stderr??'')+(r.error??'');
 }catch{$('status').textContent='error'}
 finally{controller=undefined;$('run').disabled=false;$('stop').disabled=true}
};
$('stop').onclick=()=>{controller?.abort();runner?.stop()};
addEventListener('pagehide',()=>{controller?.abort();runner?.dispose()});
window.research={run:async(input,options)=>(await getRunner()).run(input,options),stop:()=>runner?.stop()};
