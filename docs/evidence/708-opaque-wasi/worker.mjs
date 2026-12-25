import {runGuest,validInput} from './guest.mjs';
let used=false;
async function diagnostics(origin){
  const blocked=async op=>{try{await op();return false}catch{return true}};
  let storageBlocked=false;
  try{storageBlocked=await new Promise(resolve=>{
    const req=indexedDB.open('active-md-wasi-synthetic');
    req.onerror=()=>resolve(true);
    req.onsuccess=()=>{req.result.close();indexedDB.deleteDatabase('active-md-wasi-synthetic');resolve(false)};
  })}catch{storageBlocked=true}
  return {opaque:self.origin==='null',storageBlocked,fetchBlocked:await blocked(()=>fetch(origin+'/controlled-probe')),scriptBlocked:await blocked(()=>importScripts(origin+'/probe-script.js'))};
}
self.onmessage=async({data})=>{
  if(used||!validInput(data?.input)||typeof data.id!=='string')return;used=true;const id=data.id;
  try{
    const diag=data.probe?await diagnostics(data.host):null;
    const result=await runGuest(data.archive,data.input,()=>self.postMessage({kind:'ready',id}));
    self.postMessage({kind:'result',id,result:{...result,diagnostics:diag}});
  }catch(e){self.postMessage({kind:'failure',id,error:String(e).slice(0,512)})}
};
