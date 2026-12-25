import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {assets} from './assets.mjs';

export async function serve(){
  const requested=[];
  const root=path.dirname(fileURLToPath(import.meta.url));
  const bytes=name=>fs.readFileSync(path.join(root,'node_modules/pyodide',name));
  for(const [name,[length,hash]] of Object.entries(assets)){
    const data=bytes(name);
    if(data.length!==length||createHash('sha256').update(data).digest('hex')!==hash)throw Error('Pinned asset mismatch: '+name);
  }
  let hostOrigin,runnerOrigin;
  const base="default-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; ";
  const permission='camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), clipboard-read=(), clipboard-write=(), fullscreen=()';
  const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.wasm':'application/wasm','.zip':'application/zip'};
  function handler(origin){return(req,res)=>{
    const u=new URL(req.url,'http://local');
    requested.push({origin,path:u.pathname,query:u.search,cookie:req.headers.cookie??''});
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Permissions-Policy',permission);
    let name,csp;
    if(u.search){res.writeHead(404);return res.end();}
    if(origin==='host'){
      csp=base+"script-src 'self'; connect-src 'none'; worker-src 'none'; frame-src "+runnerOrigin+"; frame-ancestors 'none'";
      if(u.pathname==='/'){name='host.html';res.setHeader('Set-Cookie','synthetic_host=marker; SameSite=Strict; Path=/');}
      else if(u.pathname==='/config.mjs'){return moduleResponse(res,csp,'export const RUNNER='+JSON.stringify(runnerOrigin)+';');}
      else if(['/host.mjs','/protocol.mjs'].includes(u.pathname))name=u.pathname.slice(1);
    }else{
      const framePolicy=base+"script-src 'self'; connect-src 'self'; worker-src 'self'; frame-src 'none'; frame-ancestors "+hostOrigin;
      // Worker CSP is sent on the worker response itself, not inferred from the frame.
      const workerPolicy=base+"script-src 'wasm-unsafe-eval' "+['/protocol.mjs','/assets/pyodide.mjs','/assets/pyodide.asm.mjs'].map(x=>runnerOrigin+x).join(' ')+"; connect-src 'none'; worker-src 'none'; child-src 'none'; frame-ancestors 'none'";
      csp=framePolicy;
      if(u.pathname==='/'){name='runner.html';}
      else if(u.pathname==='/opaque.html'){res.setHeader('Content-Type','text/html');res.setHeader('Content-Security-Policy',framePolicy);return res.end('<!doctype html><script src="/opaque.js"></script>');}
      else if(u.pathname==='/opaque.js')return moduleResponse(res,framePolicy,`(async()=>{let storageBlocked=false,workerBlocked=false;try{indexedDB.open('synthetic-opaque')}catch{storageBlocked=true}try{workerBlocked=await new Promise(resolve=>{const w=new Worker('/probe-worker.mjs',{type:'module'});const finish=value=>{clearTimeout(t);w.terminate();resolve(value)};const t=setTimeout(()=>finish(false),300);w.onmessage=()=>finish(false);w.onerror=e=>{e.preventDefault();finish(true)}})}catch{workerBlocked=true}parent.postMessage({kind:'opaque-probe',storageBlocked,workerBlocked},${JSON.stringify(hostOrigin)})})()`);
      else if(u.pathname==='/config.mjs')return moduleResponse(res,csp,'export const HOST='+JSON.stringify(hostOrigin)+';');
      else if(u.pathname==='/worker.mjs'){name='worker.mjs';csp=workerPolicy;}
      else if(['/runner.mjs','/protocol.mjs','/assets.mjs'].includes(u.pathname))name=u.pathname.slice(1);
      else if(u.pathname.startsWith('/assets/')&&Object.hasOwn(assets,u.pathname.slice(8))){
        const asset=u.pathname.slice(8);
        res.setHeader('Content-Security-Policy',workerPolicy);res.setHeader('Cross-Origin-Resource-Policy','same-origin');
        res.setHeader('Cache-Control','public, max-age=31536000, immutable');
        res.setHeader('Content-Type',types[path.extname(asset)]??'application/octet-stream');
        return res.end(bytes(asset));
      }
    }
    // Controlled targets succeed if a request ever escapes; the server-side request list is the oracle.
    if(u.pathname==='/controlled-probe'){res.setHeader('Content-Type','text/plain');return res.end('synthetic probe');}
    if(origin==='runner'&&u.pathname==='/probe-worker.mjs'){return moduleResponse(res,csp,'self.postMessage("synthetic worker reached")');}
    if(origin==='runner'&&u.pathname==='/probe-script.mjs'){return moduleResponse(res,csp,'export const synthetic=true;');}
    if(!name){res.writeHead(404);return res.end();}
    res.setHeader('Content-Security-Policy',csp);
    res.setHeader('Content-Type',types[path.extname(name)]);
    return res.end(fs.readFileSync(path.join(root,name)));
  };}
  function moduleResponse(res,csp,source){
    res.setHeader('Content-Security-Policy',csp);res.setHeader('Content-Type',types['.mjs']);res.end(source);
  }
  const host=http.createServer(handler('host')),runner=http.createServer(handler('runner'));
  for(const [origin,s] of [['host',host],['runner',runner]])s.on('upgrade',(req,socket)=>{
    requested.push({origin,path:new URL(req.url,'http://local').pathname,query:'',cookie:req.headers.cookie??''});
    socket.destroy();
  });
  const listen=s=>new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));
  await Promise.all([listen(host),listen(runner)]);
  hostOrigin='http://localhost:'+host.address().port;runnerOrigin='http://127.0.0.1:'+runner.address().port;
  return {hostOrigin,runnerOrigin,requested,close(){host.close();runner.close();}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const s=await serve();console.log('Local synthetic demo: '+s.hostOrigin);
}
