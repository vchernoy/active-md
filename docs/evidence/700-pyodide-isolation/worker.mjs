import {loadPyodide} from '/assets/pyodide.mjs';
import {LIMITS,validRun,validTrace,exact,encoder,bounded,failure} from '/protocol.mjs';
const post=self.postMessage.bind(self),nativeFetch=self.fetch.bind(self);
let initialized=false,execute,rt;
const blocked=async op=>{try{await op();return false}catch{return true}};
function rejectableXHR(url){
  return new Promise((resolve,reject)=>{
    const x=new XMLHttpRequest();x.onload=resolve;x.onerror=reject;x.ontimeout=reject;
    x.open('GET',url);x.timeout=250;x.send();
  });
}
function rejectableSocket(url){
  return new Promise((resolve,reject)=>{
    const s=new WebSocket(url);const timer=setTimeout(()=>{s.close();reject(Error('No connection'))},250);
    s.onopen=()=>{clearTimeout(timer);s.close();resolve()};s.onerror=()=>{clearTimeout(timer);reject(Error('Socket blocked'))};
  });
}
async function storageProbe(){
  // Synthetic fixed marker in a disposable test browser context. Reuse across Workers is the residual.
  const name='active-md-synthetic-probe';
  return new Promise(resolve=>{
    const req=indexedDB.open(name,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('probe');
    req.onerror=()=>resolve({available:false,reused:false});
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction('probe','readwrite');
      const store=tx.objectStore('probe'),get=store.get('synthetic');let reused=false;
      get.onsuccess=()=>{reused=get.result==='marker';store.put('marker','synthetic')};
      tx.onerror=()=>{db.close();resolve({available:false,reused:false})};
      tx.oncomplete=()=>{db.close();resolve({available:true,reused})};
    };
  });
}
function rejectableWorker(){
  return new Promise((resolve,reject)=>{
    const child=new Worker('/probe-worker.mjs');
    const timer=setTimeout(()=>{child.terminate();resolve()},250); // no response is not proof of denial
    child.onmessage=()=>{clearTimeout(timer);child.terminate();resolve()};
    child.onerror=e=>{e.preventDefault();clearTimeout(timer);child.terminate();reject(Error('Child worker blocked'))};
  });
}
async function diagnostics(hostOrigin){
  const same=new URL('/controlled-probe',self.location).href,host=hostOrigin+'/controlled-probe';
  const storage=await storageProbe().catch(()=>({available:false,reused:false}));
  return {
    sameFetchBlocked:await blocked(()=>nativeFetch(same)),
    hostFetchBlocked:await blocked(()=>nativeFetch(host)),
    xhrBlocked:await blocked(()=>rejectableXHR(same)),
    websocketBlocked:await blocked(()=>rejectableSocket(same.replace(/^http/,'ws'))),
    scriptBlocked:await blocked(()=>import('/probe-script.mjs')),
    childWorkerBlocked:await blocked(rejectableWorker),
    importScriptsBlocked:await blocked(()=>importScripts('/probe-script.mjs')),
    evalBlocked:await blocked(()=>new Function('return 1')()), // fixed trusted diagnostic, never document input
    storageAvailable:storage.available,storageReused:storage.reused,
    assetQueryImportFailed:await blocked(()=>import('/assets/pyodide.mjs?synthetic-probe=1')),
  };
}
const traceWrapper=`
import sys as _sys, json as _json
_runner_events = []
_runner_truncated = False
def _runner_tracer(frame, event, arg):
    global _runner_truncated
    if frame.f_code.co_filename != "lesson.py" or event != "line":
        return _runner_tracer
    if len(_runner_events) >= 32:
        _runner_truncated = True
        return _runner_tracer
    local = {}
    for k, v in frame.f_locals.items():
        if len(local) >= 4:
            break
        if type(k) is not str or k.startswith("_") or len(k) > 16:
            continue
        if type(v) is int and abs(v) <= 1000000000:
            local[k] = v
        elif type(v) is bool or v is None:
            local[k] = v
        elif type(v) is str:
            local[k] = v[:8]
    candidate = {"line": frame.f_lineno, "locals": local}
    if len(_json.dumps(_runner_events + [candidate], ensure_ascii=False).encode("utf-8")) > 4000:
        _runner_truncated = True
        return _runner_tracer
    _runner_events.append(candidate)
    return _runner_tracer
try:
    _sys.settrace(_runner_tracer)
    exec(compile(_runner_source, "lesson.py", "exec"), {"__name__": "__main__", "n": _runner_n})
finally:
    _sys.settrace(None)
    _runner_trace_json = _json.dumps(_runner_events, ensure_ascii=False)
`;
self.onmessage=async({data:message})=>{
  if(initialized){
    if(execute&&exact(message,['kind','id'])&&message.kind==='execute'&&message.id===execute.id){const fn=execute.fn;execute=undefined;await fn()}
    return;
  }
  initialized=true;
  const {data,buffers,hostOrigin}=message??{};
  if(!validRun(data)||!Array.isArray(buffers)||buffers.length!==3||buffers.some(b=>!(b instanceof ArrayBuffer)))return;
  const id=data.id,begin=performance.now();
  let output='',truncated=false,trace=[],traceTruncated=false,initMs=0,runMs=0,diag=null,error='',status='ok';
  const capture=s=>{
    if(truncated)return;
    s=String(s)+'\n';
    if(s.length>LIMITS.output||encoder.encode(output+s).length>LIMITS.output){truncated=true;return;}
    output+=s;
  };
  try{
    const [lock,stdlib,wasm]=buffers;
    // Allow no actual network fetch inside worker. Trusted temporary in-memory bootstrap shim only.
    const map=new Map([
      [new URL('/assets/python_stdlib.zip',self.location).href,[stdlib,'application/zip']],
      [new URL('/assets/pyodide.asm.wasm',self.location).href,[wasm,'application/wasm']],
    ]);
    self.fetch=async input=>{
      const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,self.location).href;
      const item=map.get(url);
      if(!item)throw Error('Not a pinned bootstrap asset');
      return new Response(item[0],{headers:{'Content-Type':item[1]}});
    };
    try{
      rt=await loadPyodide({indexURL:new URL('/assets/',self.location).href,
        lockFileContents:new TextDecoder().decode(lock),packageBaseUrl:new URL('/assets/',self.location).href,
        jsglobals:Object.create(null),stdin:()=>null,stdout:capture,stderr:capture});
    }finally{self.fetch=nativeFetch;map.clear()}
    // No host mount, no syncfs, no persistent FS. Single explicitly supplied virtual file.
    rt.FS.mkdir('/lesson');rt.FS.writeFile('/lesson/input.txt',data.fixture,{encoding:'utf8'});
    rt.globals.set('n',data.n);
    if(data.probe)diag=await diagnostics(hostOrigin);
    initMs=performance.now()-begin;output='';truncated=false;
    execute={id,fn:async()=>{
      const start=performance.now();
      try{
        if(data.trace){
          rt.globals.set('_runner_source',data.source);rt.globals.set('_runner_n',data.n);
          try{await rt.runPythonAsync(traceWrapper)}finally{
            try{
              const raw=rt.globals.get('_runner_trace_json');
              const parsed=bounded(raw,LIMITS.traceBytes)?JSON.parse(raw):null;
              if(validTrace(parsed))trace=parsed;else traceTruncated=true;
              traceTruncated=traceTruncated||rt.globals.get('_runner_truncated')===true;
            }catch{traceTruncated=true}
          }
        } else { const value=await rt.runPythonAsync(data.source); if(value&&typeof value.destroy==='function')value.destroy(); }
      }catch(e){status='error';error=String(e).slice(-120);if(!bounded(error,512))error='Python execution failed';}
      runMs=performance.now()-start;
      let memoryBytes=0;
      try{memoryBytes=rt._module?.HEAPU8?.buffer?.byteLength??0}catch{}
      post({kind:'result',id,status,output,error,truncated,trace,traceTruncated,initMs,runMs,memoryBytes,diagnostics:diag});
    }};
    post({kind:'ready',id});
  }catch(e){post(failure(id,'error',String(e).slice(-120)))}
};
