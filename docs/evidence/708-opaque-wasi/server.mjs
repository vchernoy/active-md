import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {ARCHIVE_SHA,LIMITS,validGuestResult} from './limits.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
export async function serve(){
  const bytes=fs.readFileSync(path.join(root,'python.zip')),bundle=fs.readFileSync(path.join(root,'dist/worker-bundle.js'));
  const hash=x=>createHash('sha256').update(x).digest('hex');
  if(bytes.length!==LIMITS.archiveBytes||hash(bytes)!==ARCHIVE_SHA)throw Error('Pinned CPython artifact mismatch');
  const workerSHA=hash(bundle),requested=[];let origin;
  const base="default-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; ";
  const server=http.createServer((req,res)=>{
    const u=new URL(req.url,'http://local');
    requested.push({path:u.pathname,query:u.search});
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    if(req.method!=='GET'||u.search){res.writeHead(404);return res.end()}
    const hostPolicy=base+"script-src 'self'; connect-src "+origin+"/python.zip "+origin+"/worker-bundle.js; frame-src "+origin+"/frame.html; worker-src 'none'; frame-ancestors 'none'";
    res.setHeader('Content-Security-Policy',hostPolicy);
    if(u.pathname==='/frame.html'){
      const script='const HOST='+JSON.stringify(origin)+',WORKER_SHA='+JSON.stringify(workerSHA)+',VALID_RESULT='+validGuestResult.toString()+';\n'+fs.readFileSync(path.join(root,'dist/frame-bundle.js'),'utf8');
      const digest=createHash('sha256').update(script).digest('base64');
      res.setHeader('Content-Security-Policy',base+"sandbox allow-scripts; script-src 'sha256-"+digest+"' 'wasm-unsafe-eval'; connect-src 'none'; worker-src blob:; frame-src 'none'; frame-ancestors "+origin);
      res.setHeader('Content-Type','text/html; charset=utf-8');return res.end('<!doctype html><meta charset="utf-8"><script>'+script+'</script>');
    }
    if(u.pathname==='/config.mjs'){res.setHeader('Content-Type','text/javascript');return res.end('export const WORKER_SHA='+JSON.stringify(workerSHA)+';')}
    if(u.pathname==='/worker-bundle.js'||u.pathname==='/python.zip'){res.setHeader('Content-Type',u.pathname.endsWith('.zip')?'application/zip':'text/javascript');return res.end(u.pathname.endsWith('.zip')?bytes:bundle)}
    if(u.pathname==='/'||u.pathname==='/host.mjs'||u.pathname==='/limits.mjs'){
      res.setHeader('Content-Type',u.pathname==='/'?'text/html; charset=utf-8':'text/javascript');
      return res.end(fs.readFileSync(path.join(root,u.pathname==='/'?'index.html':u.pathname==='/host.mjs'?'dist/host-bundle.js':u.pathname.slice(1))));
    }
    if(u.pathname==='/controlled-probe'){res.setHeader('Content-Type','text/plain');return res.end('synthetic')}
    if(u.pathname==='/probe-script.js'){res.setHeader('Content-Type','text/javascript');return res.end('self.synthetic=true')}
    res.writeHead(404);res.end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  origin='http://127.0.0.1:'+server.address().port;
  return {origin,requested,workerBytes:bundle.length,close:()=>server.close()};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){const s=await serve();console.log(s.origin)}
