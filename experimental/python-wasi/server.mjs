import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {preparePythonAssets} from './assets.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
export async function serve(){
 const archive=fs.readFileSync(path.join(root,'python.zip')),worker=fs.readFileSync(path.join(root,'dist/worker-bundle.js')),frame=fs.readFileSync(path.join(root,'dist/frame-bundle.js'));
 const requested=[];let origin,assets;
 const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://local');requested.push({path:u.pathname,query:u.search});
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  if(req.method!=='GET'||u.search){res.writeHead(404);return res.end()}
  const base="default-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; ";
  res.setHeader('Content-Security-Policy',base+"script-src 'self'; connect-src "+origin+"/python.zip "+origin+"/worker.js "+origin+"/frame.html; frame-src "+origin+"/frame.html; worker-src 'none'; frame-ancestors 'none'");
  if(u.pathname==='/frame.html'){res.setHeader('Content-Security-Policy',assets.frameCSP);res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(assets.body)}
  if(u.pathname==='/config.mjs'){res.setHeader('Content-Type','text/javascript');return res.end('export default '+JSON.stringify(assets.config)+';')}
  if(u.pathname==='/worker.js'||u.pathname==='/python.zip'){res.setHeader('Content-Type',u.pathname.endsWith('.zip')?'application/zip':'text/javascript');return res.end(u.pathname.endsWith('.zip')?archive:worker)}
  if(u.pathname==='/'||u.pathname==='/host.mjs'){
    res.setHeader('Content-Type',u.pathname==='/'?'text/html; charset=utf-8':'text/javascript');
    return res.end(fs.readFileSync(path.join(root,u.pathname==='/'?'index.html':'dist/host-bundle.js')));
  }
  res.writeHead(404);res.end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 origin='http://127.0.0.1:'+server.address().port;
 assets=preparePythonAssets({archive,worker,frame,origin,assetBase:origin+'/',enabled:true});
 return {origin,requested,close:()=>server.close()};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){const s=await serve();console.log(s.origin)}
