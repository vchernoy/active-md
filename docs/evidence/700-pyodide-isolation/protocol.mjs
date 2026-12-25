export const LIMITS=Object.freeze({source:8192,fixture:2048,output:4096,traceEvents:32,traceBytes:4096,startupMs:12000,runMs:1400,absoluteMs:15500});
export const encoder=new TextEncoder();
export function bounded(x,limit){return typeof x==='string'&&x.length<=limit&&encoder.encode(x).length<=limit}
export function exact(object,keys){
  return object!==null&&typeof object==='object'&&!Array.isArray(object)&&Object.keys(object).length===keys.length&&keys.every(k=>Object.hasOwn(object,k));
}
export function validId(id){return typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id)}
export function validRun(x){
  return exact(x,['kind','id','source','n','fixture','trace','probe'])&&x.kind==='run'&&validId(x.id)&&bounded(x.source,LIMITS.source)&&
    Number.isSafeInteger(x.n)&&x.n>=0&&x.n<=100&&bounded(x.fixture,LIMITS.fixture)&&typeof x.trace==='boolean'&&typeof x.probe==='boolean';
}
export function validTrace(x){
  return Array.isArray(x)&&x.length<=LIMITS.traceEvents&&x.every(e=>exact(e,['line','locals'])&&Number.isSafeInteger(e.line)&&e.line>=1&&e.line<=8192&&
    e.locals!==null&&typeof e.locals==='object'&&!Array.isArray(e.locals)&&Object.keys(e.locals).length<=4&&Object.entries(e.locals).every(([k,v])=>
      bounded(k,64)&&(v===null||typeof v==='boolean'||(Number.isSafeInteger(v)&&Math.abs(v)<=1000000000)||bounded(v,64))))&&
    bounded(JSON.stringify(x),LIMITS.traceBytes);
}
const diagKeys=['sameFetchBlocked','hostFetchBlocked','xhrBlocked','websocketBlocked','scriptBlocked','childWorkerBlocked','importScriptsBlocked','evalBlocked','storageAvailable','storageReused','assetQueryImportFailed'];
export function validResult(x){
  return exact(x,['kind','id','status','output','error','truncated','trace','traceTruncated','initMs','runMs','memoryBytes','diagnostics'])&&
    x.kind==='result'&&validId(x.id)&&['ok','error','timeout','stopped'].includes(x.status)&&bounded(x.output,LIMITS.output)&&bounded(x.error,512)&&typeof x.truncated==='boolean'&&
    validTrace(x.trace)&&typeof x.traceTruncated==='boolean'&&Number.isFinite(x.initMs)&&x.initMs>=0&&Number.isFinite(x.runMs)&&x.runMs>=0&&
    Number.isSafeInteger(x.memoryBytes)&&x.memoryBytes>=0&&
    (x.diagnostics===null||(exact(x.diagnostics,diagKeys)&&diagKeys.every(k=>typeof x.diagnostics[k]==='boolean')));
}
export function failure(id,status,error){return {kind:'result',id,status,output:'',error:bounded(error,512)?error:'Runner failure',truncated:false,trace:[],traceTruncated:false,initMs:0,runMs:0,memoryBytes:0,diagnostics:null}}
