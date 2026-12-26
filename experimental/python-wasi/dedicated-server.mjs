// Local disposable dual-site fixture. This module is never packed or deployed.
// The browser and Node use the real installed private package, not copied code.
import http from 'node:http';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {DEDICATED_PATH} from './dedicated-loopback.mjs';

const root=fileURLToPath(new URL('./',import.meta.url));
const npm=(args,cwd=root)=>execFileSync('npm',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']});
const listen=server=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const close=server=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
const cspBase="default-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; ";
const demoPage=readFileSync(new URL('index.html',import.meta.url),'utf8').replace('src="/host.mjs"','src="/client.mjs"');
const demoClient=readFileSync(new URL('dedicated-client.mjs',import.meta.url),'utf8');
const responseHeaders=(res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('Content-Security-Policy',cspBase+"frame-ancestors 'none'");
};
function send(res,contentType,body){
 const bytes=Buffer.from(body);
 res.setHeader('Content-Type',contentType);
 res.setHeader('Content-Length',String(bytes.length));
 res.setHeader('Content-Encoding','identity');
 res.end(bytes);
}
function deny(res){res.writeHead(404);res.end()}

// Exactly a cross-site CORS GET from the known parent, or a frame navigation.
// Request headers are browser signals, not authentication; all served bytes are
// fixed, reviewed, nonsecret assets. The dedicated server has no user data.
export function dedicatedRequest(req,{assetHost,parentOrigin}){
 const h=req.headers;
 if(req.method!=='GET'||h.host!==assetHost||h.cookie!==undefined||h.authorization!==undefined||
   h['proxy-authorization']!==undefined||h.referer!==undefined||h['sec-fetch-site']!=='cross-site')return null;
 const filename=['python.zip','worker.js','frame.html'].find(name=>req.url===DEDICATED_PATH+name);
 if(!filename)return null;
 if(h.origin===parentOrigin&&h['sec-fetch-mode']==='cors'&&h['sec-fetch-dest']==='empty')return {filename,cors:true};
 if(filename==='frame.html'&&h.origin===undefined&&h['sec-fetch-mode']==='navigate'&&h['sec-fetch-dest']==='iframe')return {filename,cors:false};
 return null;
}

export async function serveDedicated({archivePath,lesson=false}){
 // A fixed synthetic lesson, chosen by the local caller only. No document or
 // request value becomes an asset path or authorizes execution.
 const page=lesson?readFileSync(new URL('lesson.html',import.meta.url),'utf8'):demoPage;
 const client=lesson?readFileSync(new URL('lesson-client.mjs',import.meta.url),'utf8'):demoClient;
 const lessonContract=lesson?readFileSync(new URL('lesson-values.mjs',import.meta.url),'utf8'):null;
 if(!archivePath)throw Error('Set the exact local official source-built archive');
 const scratch=mkdtempSync(join(tmpdir(),'python-dedicated-consumer-'));
 const hostRequests=[],assetRequests=[];let parentOrigin,assetOrigin,assets,runner,hostServer,assetServer;
 try{
  const packed=JSON.parse(npm(['pack','--ignore-scripts','--json','--pack-destination',scratch]))[0];
  const consumer=join(scratch,'consumer');mkdirSync(consumer);
  writeFileSync(join(consumer,'package.json'),JSON.stringify({private:true,type:'module',name:'dedicated-consumer',version:'0.0.0'}));
  npm(['install','--ignore-scripts','--offline','--no-audit','--no-fund',join(scratch,packed.filename)],consumer);
  writeFileSync(join(consumer,'resolve.mjs'),"export {loadPythonAssets} from 'active-md-experimental-python-wasi/assets';\nexport const runner=import.meta.resolve('active-md-experimental-python-wasi');\n");
  const installed=await import(pathToFileURL(join(consumer,'resolve.mjs')));
  runner=readFileSync(fileURLToPath(installed.runner));
  hostServer=http.createServer((req,res)=>{
   responseHeaders(res);
   hostRequests.push({path:req.url,hasCookie:req.headers.cookie!==undefined});
   if(req.method!=='GET'||req.headers.host!==new URL(parentOrigin).host)return deny(res);
   res.setHeader('Content-Security-Policy',cspBase+"script-src 'self'; connect-src "+
    ['python.zip','worker.js','frame.html'].map(name=>assetOrigin+DEDICATED_PATH+name).join(' ')+
    "; frame-src "+assetOrigin+DEDICATED_PATH+"frame.html; worker-src 'none'; frame-ancestors 'none'");
   if(req.url==='/'){
    // Synthetic host-only credential used to prove site separation. Never a real account cookie.
    res.setHeader('Set-Cookie','synthetic_parent=present; HttpOnly; SameSite=Strict; Path=/');
    return send(res,'text/html; charset=utf-8',page);
   }
   if(req.url==='/client.mjs')return send(res,'text/javascript',client);
   if(req.url==='/lesson-values.mjs'&&lessonContract!==null)return send(res,'text/javascript',lessonContract);
   if(req.url==='/runner.mjs')return send(res,'text/javascript',runner);
   if(req.url==='/config.mjs')return send(res,'text/javascript','export default '+JSON.stringify(assets.config)+';\n');
   return deny(res);
  });
  assetServer=http.createServer((req,res)=>{
   responseHeaders(res);
   const accepted=dedicatedRequest(req,{assetHost:new URL(assetOrigin).host,parentOrigin});
   // Record only synthetic fixture request properties, never cookies/authorization values.
   assetRequests.push({path:req.url,accepted:accepted?.filename??null,cors:accepted?.cors??false,
     hasCookie:req.headers.cookie!==undefined,hasAuthorization:req.headers.authorization!==undefined,
     origin:req.headers.origin??null,site:req.headers['sec-fetch-site']??null,mode:req.headers['sec-fetch-mode']??null,dest:req.headers['sec-fetch-dest']??null});
   if(!accepted)return deny(res);
   if(accepted.cors){
    res.setHeader('Access-Control-Allow-Origin',parentOrigin);
    res.setHeader('Access-Control-Expose-Headers','Content-Encoding, Content-Length, Content-Type');
    res.setHeader('Vary','Origin');
   }
   if(accepted.filename==='frame.html'){
    res.setHeader('Content-Security-Policy',assets.frameCSP);
    return send(res,'text/html; charset=utf-8',assets.body);
   }
   if(accepted.filename==='worker.js')return send(res,'text/javascript',assets.worker);
   return send(res,'application/zip',assets.archive);
  });
  await listen(hostServer);parentOrigin='http://localhost:'+hostServer.address().port;
  await listen(assetServer);assetOrigin='http://127.0.0.1:'+assetServer.address().port;
  assets=installed.loadPythonAssets({enabled:true,dedicatedLoopback:true,origin:parentOrigin,
    assetBase:assetOrigin+DEDICATED_PATH,archivePath});
  return {parentOrigin,assetOrigin,assetBase:assets.config.assetBase,hostRequests,assetRequests,workerBytes:Buffer.from(assets.worker),
   close:async()=>{await Promise.all([close(hostServer),close(assetServer)]);rmSync(scratch,{recursive:true,force:true})}};
 }catch(error){
  if(hostServer?.listening)await close(hostServer);if(assetServer?.listening)await close(assetServer);
  rmSync(scratch,{recursive:true,force:true});throw error;
 }
}
