import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {serve} from './server.mjs';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {LIMITS,ARTIFACT} from './limits.mjs';
import {LESSON_SOURCE,LESSON_VALUES_MODE} from './lesson-values.mjs';
import {gzipSync} from 'node:zlib';
const server=await serve(),engine=process.env.BROWSER??'chromium',launcher={chromium,firefox,webkit}[engine];
assert.ok(launcher);
const opts={headless:true};
if(engine==='chromium')opts.args=['--enable-automation'];
if(process.env.USE_SPARTICUZ==='1'&&engine==='chromium'){const {default:c}=await import('@sparticuz/chromium');opts.executablePath=await c.executablePath()}
let browser;
try{
 browser=await launcher.launch(opts);
 if(engine==='chromium'){const cdp=await browser.newBrowserCDPSession();const {arguments:flags}=await cdp.send('Browser.getBrowserCommandLine');
 assert.ok(!flags.some(x=>x==='--disable-web-security'||x==='--disable-site-isolation-trials'||(/--disable-features=/.test(x)&&/IsolateOrigins|site-per-process/.test(x))));
 console.log('Chromium',browser.version(),'OS sandbox disabled',flags.includes('--no-sandbox'));await cdp.detach()}
 else console.log(engine,browser.version(),'using default Playwright settings');
 const context=await browser.newContext({viewport:{width:390,height:844}}),external=[];
 await context.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():(external.push(r.request().url()),r.abort()));
 const page=await context.newPage();page.on('console',m=>{if(m.type()==='error') console.log('browser:',m.text().slice(0,250))});page.on('pageerror',e=>console.log('page error',String(e)));
 await page.goto(server.origin);await page.waitForFunction(()=>!!window.research);
 assert.equal(server.requested.filter(x=>x.path==='/python.zip'||x.path==='/worker.js').length,0);
 const deniedValues=await page.evaluate(input=>window.research.run(input),{source:LESSON_SOURCE,n:4,fixture:'',trace:LESSON_VALUES_MODE});
 assert.deepEqual(deniedValues,{status:'invalid'});
 assert.equal(server.requested.filter(x=>x.path==='/python.zip'||x.path==='/worker.js').length,0);
 const run=async(source,options={})=>page.evaluate(({source,options})=>window.research.run({source,n:4,fixture:'synthetic',...options.input},{probe:options.probe??false}),{source,options});
 const first=await run("import sys\nprint(sys.version_info[:3])\nprint(sum(range(n)))\nprint(open('/lesson/input.txt').read())",{probe:true});
 console.log('first',JSON.stringify(first));console.log('requests',server.requested);
 assert.equal(first.status,'result');assert.equal(first.output,'(3, 14, 11)\n6\nsynthetic\n');
 

 assert.equal(first.imports,42);assert.equal(first.finalPages,640);assert.equal(first.maxBlocked,true);
 const lineTrace=await run('total=0\nfor i in range(3):\n    total+=i\nprint(total)',{input:{trace:true}});assert.equal(lineTrace.output,'3\n');assert.deepEqual(lineTrace.trace,[1,2,3,2,3,2,3,2,4]);assert.equal(lineTrace.traceTruncated,false);
 const traceCap=await run('for i in range(100):\n    x=i',{input:{trace:true}});assert.equal(traceCap.trace.length,64);assert.equal(traceCap.traceTruncated,true);
 const traceDenied=await run("import os\ntry:\n    os.write(5,b'fake')\nexcept OSError:\n    print('denied trace')");assert.equal(traceDenied.output,'denied trace\n');assert.deepEqual(traceDenied.trace,[]);
 const traceFlood=await run("import os\ntry:\n    os.write(5,b'x'*2000)\nexcept OSError:\n    print('bounded trace')",{input:{trace:true}});assert.equal(traceFlood.output,'bounded trace\n');assert.ok(traceFlood.traceTruncated);assert.ok(traceFlood.trace.length<=64);
 const stdin=await run('print(input())',{input:{fixture:'input line\n'}});assert.equal(stdin.output,'input line\n');
 const firstRequests=server.requested.filter(x=>x.path==='/python.zip'||x.path==='/worker.js').length;assert.equal(firstRequests,2);
 const compat=await run(`from dataclasses import dataclass
from collections import Counter
from decimal import Decimal
from pathlib import Path
from typing import List
import math,re,json
@dataclass
class Record:
    name: str
    nums: List[int]
r=Record("Привет 😀",[1,2,2])
print(json.dumps([r.name,dict(Counter(r.nums)),str(Decimal("0.1")+Decimal("0.2")),math.isqrt(87),re.findall(r"[0-9]+","x12"),Path("/lesson/input.txt").read_text()],ensure_ascii=False))`,{input:{fixture:'Unicode 😀'}});
 console.log('compatibility',JSON.stringify(compat));assert.equal(compat.exit,0);assert.equal(compat.output,'["Привет 😀", {"1": 1, "2": 2}, "0.3", 9, ["12"], "Unicode 😀"]\n');
 const imports=await run(`import importlib
for name in ("js","pyodide_js","_pyodide_core","ctypes","zlib","ssl","sqlite3","asyncio","numpy"):
    try:
        importlib.import_module(name)
        print(name, "available")
    except ImportError:
        print(name, "absent")`);
 console.log('module coverage',imports.output.trim());assert.equal(imports.exit,0);for(const name of ['js','pyodide_js','_pyodide_core','numpy'])assert.match(imports.output,new RegExp('^'+name+' absent$','m'));
 const io=await run(`import os
marker=7
print("source",open("/lesson/input.txt").read())
for p,mode in [("/lesson/input.txt","w"),("/lesson/new.txt","w"),("/host-only-synthetic.txt","r"),("/lesson/../../host-only-synthetic.txt","r")]:
    try:
        f=open(p,mode);f.close();print("UNEXPECTED",p)
    except OSError:
        print("denied",p)
try:
    os.mkdir("/lesson/new")
    print("UNEXPECTED mkdir")
except OSError:
    print("denied mkdir")
try:
    import socket
    s=socket.socket();s.connect(("127.0.0.1",${new URL(server.origin).port}));print("UNEXPECTED socket")
except Exception as e:
    print("socket denied",type(e).__name__)
print("only env",sorted(os.environ))`,{probe:true,input:{fixture:'first'}});
 console.log('IO',JSON.stringify(io));assert.equal(io.exit,0);assert.doesNotMatch(io.output,/UNEXPECTED/);assert.match(io.output,/socket denied/);assert.ok(io.denials>=3);
 
 const fresh=await run("import os\nprint('marker' in globals(),os.path.exists('/lesson/new.txt'))\nprint(open('/lesson/input.txt').read())",{input:{fixture:'second'}});
 assert.equal(fresh.output,'False False\nsecond\n');assert.equal(fresh.exit,0);
 const memory=await run(`blocks=[]
try:
    for i in range(12):
        blocks.append(bytearray(8*1024*1024))
    print("UNEXPECTED unlimited memory")
except MemoryError:
    print("bounded memory",len(blocks))`);
 console.log('memory',JSON.stringify(memory));assert.equal(memory.status,'result');assert.ok(memory.finalPages<=1024&&memory.finalPages>=640&&memory.maxBlocked);assert.doesNotMatch(memory.output,/UNEXPECTED/);assert.match(memory.output,/bounded memory/);
 const oversized=await run("import os\nprint('prefix',flush=True)\ntry:\n    os.write(1,b'x'*10000)\nexcept OSError:\n    print('bounded write',flush=True)");
 console.log('oversize',JSON.stringify(oversized));assert.equal(oversized.status,'result');assert.ok(oversized.truncated);assert.match(oversized.output,/bounded write/);assert.ok(new TextEncoder().encode(oversized.output+oversized.stderr).length<=4096);
 const binary=await run("import os\nos.write(1,b'A'+b'\\xff'*1400)");
 assert.equal(binary.status,'result');assert.equal(binary.output,'A'+'\uFFFD'.repeat(1365));assert.ok(binary.truncated);assert.equal(new TextEncoder().encode(binary.output).length,4096);
 const boundary=await run("import os\nos.write(1,b'\\xff'+b'a'*4091+'😀'.encode())");
 assert.equal(boundary.status,'result');assert.equal(boundary.output,'\uFFFD'+'a'.repeat(4091));assert.ok(boundary.truncated);assert.equal(new TextEncoder().encode(boundary.output).length,4094);
 const descriptors=await run(`for i in range(2000):
    try:
        open('/lesson/input.txt').close()
    except OSError:
        print('bounded descriptors',i)
        break`);
 assert.match(descriptors.output,/bounded descriptors/);assert.ok(descriptors.denials>0);
 const traceSource=`import sys,json
events=[]
def tracer(frame,event,arg):
    if frame.f_code.co_filename=="trace_fixture.py" and event=="line" and len(events)<32:
        events.append([frame.f_lineno,{k:v for k,v in frame.f_locals.items() if type(v) is int}])
    return tracer
sys.settrace(tracer)
exec(compile("total=0\\nfor i in range(4):\\n    total+=i\\nprint(total)","trace_fixture.py","exec"),{})
sys.settrace(None)
print(json.dumps(events,sort_keys=True))`;
 const native=process.env.NATIVE_PYTHON;assert.ok(native,'Set NATIVE_PYTHON to the source-built native CPython helper');
 const version=spawnSync(native,['--version'],{encoding:'utf8'});assert.equal(version.stdout.trim(),'Python '+ARTIFACT.version);
 const reference=spawnSync(native,['-c',traceSource],{encoding:'utf8'});assert.equal(reference.status,0,reference.stderr);
 const trace=await run(traceSource);assert.equal(trace.exit,0);assert.equal(trace.output,reference.stdout);
 console.log('trace matches trusted native CPython reference',JSON.parse(trace.output.split('\n')[1]).length,'events');
 for(const n of [NaN,Infinity,-1,1.5,101]){
   const bad=await run('print(1)',{input:{n}});assert.equal(bad.status,'invalid');
 }
 // Actual source-window+nonce check: delay the real frame; a second opaque frame
 // sends a correct nonce first, plus an explicit wrong-origin message.
 let frameRequests=0;const frameUrl=server.origin+'/frame.html';
 await page.route(frameUrl,async route=>{if(++frameRequests===1)await new Promise(r=>setTimeout(r,500));await route.continue()});
 const forgedPromise=page.evaluate(async ()=>{
   let rogue;
   window.rogueDelivered=false;window.hostSpoofDelivered=false;
   const listener=e=>{
     if(e.data?.kind==='opaque-ready'&&e.source===rogue?.contentWindow)window.rogueDelivered=true;
     if(e.data?.kind==='opaque-ready'&&e.source===window)window.hostSpoofDelivered=true;
   };
   addEventListener('message',listener);
   const promise=window.research.run({source:'print("origin check")',n:1,fixture:''});
   const real=document.querySelector('iframe');
   const src=real.src,id=new URL(src).hash.slice(1);
   rogue=document.createElement('iframe');rogue.hidden=true;rogue.sandbox='allow-scripts';rogue.src=src;document.body.append(rogue);
   window.postMessage({kind:'opaque-ready',id},location.origin);
   const result=await promise;
   const flags={rogue:window.rogueDelivered,host:window.hostSpoofDelivered};
   rogue.remove();removeEventListener('message',listener);return {result,flags};
 });
 const forged=await forgedPromise;await page.unroute(frameUrl);
 assert.deepEqual(forged.flags,{rogue:true,host:true});assert.equal(forged.result.output,'origin check\n');
 // Trusted outer Worker deadline and actual UI Stop/recovery.
 const loop=await run('while True: pass');assert.equal(loop.status,'timeout');assert.equal(loop.phase,'worker');assert.equal(await page.locator('iframe').count(),0);
 await page.locator('#source').fill('while True: pass');await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='Executing');
 const frame=page.frames().find(f=>f.url().startsWith(frameUrl));
 const sop=await frame.evaluate(()=>{
   let dom=false,storage=false;try{void parent.document.body;dom=true}catch{}try{void indexedDB;indexedDB.open('synthetic-denied');storage=true}catch{}
   return {dom,storage,opaque:origin==='null'};
 });
 assert.deepEqual(sop,{dom:false,storage:false,opaque:true});
 await page.locator('#stop').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='stopped');assert.equal(await page.locator('iframe').count(),0);
 await page.locator('#source').fill('print("<script>synthetic</script>")');await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='result');
 assert.equal(await page.locator('#output').textContent(),'<script>synthetic</script>\n');assert.equal(await page.locator('#output script').count(),0);
 assert.equal(server.requested.filter(x=>x.path==='/python.zip'||x.path==='/worker.js').length,2,'one trusted cached bundle/archive fetch');
 // Alter trusted Worker bytes at network boundary; digest failure occurs before any frame/Blob.
 const frameTamper=await context.newPage();
 await frameTamper.route(server.origin+'/frame.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>wrong frame'}));await frameTamper.goto(server.origin);
 const blockedFrame=await frameTamper.evaluate(()=>window.research.run({source:'print(1)',n:1,fixture:''}));assert.equal(blockedFrame.status,'error');assert.equal(await frameTamper.locator('iframe').count(),0);await frameTamper.close();
 const encodedPage=await context.newPage();
 await encodedPage.route(server.origin+'/worker.js',r=>r.fulfill({contentType:'text/javascript',headers:{'content-encoding':'gzip'},body:gzipSync(fs.readFileSync('dist/worker-bundle.js'))}));
 await encodedPage.goto(server.origin);
 const encoded=await encodedPage.evaluate(()=>window.research.run({source:'print(1)',n:1,fixture:''}));
 assert.equal(encoded.status,'error');assert.equal(await encodedPage.locator('iframe').count(),0);await encodedPage.close();
 const tamperPage=await context.newPage();
 await tamperPage.route(server.origin+'/worker.js',r=>r.fulfill({contentType:'text/javascript',body:'/* altered synthetic bundle */'}));await tamperPage.goto(server.origin);
 const tamper=await tamperPage.evaluate(()=>window.research.run({source:'print(1)',n:1,fixture:''}));
 assert.equal(tamper.status,'error');assert.match(tamper.error,/runner unavailable/);assert.equal(await tamperPage.locator('iframe').count(),0);await tamperPage.close();
 // Independently verify the opaque frame refuses a transferred untrusted Blob source,
 // even with a direct trusted test-parent message and exact nonce.
 const frameReject=await page.evaluate(({origin,archiveBytes})=>new Promise(resolve=>{
   const id=crypto.randomUUID(),frame=document.createElement('iframe');
   frame.hidden=true;frame.sandbox='allow-scripts';frame.src=origin+'/frame.html#'+id;
   const handler=e=>{
     if(e.origin!=='null'||e.source!==frame.contentWindow||e.data?.id!==id)return;
     removeEventListener('message',handler);
     const channel=new MessageChannel();channel.port1.onmessage=ev=>{channel.port1.close();frame.remove();resolve(ev.data)};
     const bytes=new ArrayBuffer(archiveBytes);
     frame.contentWindow.postMessage({id,code:'/* untrusted synthetic */',archive:bytes,input:{source:'print(1)',n:1,fixture:''}},'*',[bytes,channel.port2]);
   };
   addEventListener('message',handler);document.body.append(frame);
 }),{origin:server.origin,archiveBytes:LIMITS.archiveBytes});
 assert.equal(frameReject.status,'error');assert.match(frameReject.error,/bundle digest mismatch/);
 // A direct trusted test-parent transfer cannot bypass the separate
 // distinct-site value-mode gate, even with the exact source and shaped bytes.
 const rejectedValuesFrame=await page.evaluate(({origin,archiveBytes,input})=>new Promise(resolve=>{
   const id=crypto.randomUUID(),frame=document.createElement('iframe');
   frame.hidden=true;frame.sandbox='allow-scripts';frame.src=origin+'/frame.html#'+id;
   const handler=e=>{
     if(e.origin!=='null'||e.source!==frame.contentWindow||e.data?.id!==id)return;
     removeEventListener('message',handler);
     const channel=new MessageChannel();channel.port1.onmessage=ev=>{channel.port1.close();frame.remove();resolve(ev.data)};
     const bytes=new ArrayBuffer(archiveBytes);
     frame.contentWindow.postMessage({id,code:'',archive:bytes,input},'*',[bytes,channel.port2]);
   };
   addEventListener('message',handler);document.body.append(frame);
 }),{origin:server.origin,archiveBytes:LIMITS.archiveBytes,input:{source:LESSON_SOURCE,n:4,fixture:'',trace:LESSON_VALUES_MODE}});
 assert.equal(rejectedValuesFrame.status,'error');assert.match(rejectedValuesFrame.error,/Value trace requires dedicated lesson origin/);

 const aborted=await page.evaluate(async()=>{const a=new AbortController();const p=window.research.run({source:'while True: pass',n:1,fixture:''},{signal:a.signal});a.abort();return p});assert.equal(aborted.status,'stopped');
 const inert=server.origin+'/frame.html';await page.route(inert,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><p>inert synthetic frame</p>'}));
 const outerStart=performance.now(),outer=await run('print(1)');assert.equal(outer.status,'timeout');assert.equal(outer.phase,'absolute');assert.equal(await page.locator('iframe').count(),0);
 console.log('outer deadline ms',Math.round(performance.now()-outerStart));await page.unroute(inert);
 assert.deepEqual(server.requested.filter(x=>x.path.includes('probe')||x.query),[]);assert.deepEqual(external,[]);
 const worker=fs.readFileSync('dist/worker-bundle.js'),frameBundle=fs.readFileSync('dist/frame-bundle.js'),host=fs.readFileSync('dist/host-bundle.js');
 console.log(JSON.stringify({workerBytes:worker.length,workerGzip:gzipSync(worker).length,frameBytes:frameBundle.length,hostBytes:host.length,archiveBytes:LIMITS.archiveBytes,compiledMs:first.compiledMs,runMs:first.runMs,originSpoofRejected:true,timeout:true,stop:true,hashDenied:true,traceEvents:JSON.parse(trace.output.split('\n')[1]).length},null,2));
}finally{await browser?.close();server.close()}
