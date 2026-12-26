// Real local browser and exact packed package/official archive only; no production site.
import assert from 'node:assert/strict';
import http from 'node:http';
import {gzipSync} from 'node:zlib';
import {chromium,firefox,webkit} from 'playwright';
import {serveDedicated} from './dedicated-server.mjs';
import {LIMITS} from './limits.mjs';
import {LESSON_SOURCE,LESSON_VALUES_MODE} from './lesson-values.mjs';
const server=await serveDedicated({archivePath:process.env.PYTHON_ARCHIVE});
const engine=process.env.BROWSER??'chromium',launcher={chromium,firefox,webkit}[engine];assert.ok(launcher);
const opts={headless:true};
if(engine==='chromium')opts.args=['--enable-automation'];
if(process.env.USE_SPARTICUZ==='1'&&engine==='chromium'){const {default:c}=await import('@sparticuz/chromium');opts.executablePath=await c.executablePath()}
let browser,wrongHost;
const request=(url,headers,method='GET')=>new Promise((resolve,reject)=>{
 const req=http.request(url,{headers,method},response=>{response.resume();response.once('end',()=>resolve(response.statusCode))});
 req.once('error',reject);req.setTimeout(5000,()=>req.destroy(Error('HTTP probe timed out')));req.end();
});
try{
 browser=await launcher.launch(opts);
 if(engine==='chromium'){
  const cdp=await browser.newBrowserCDPSession(),{arguments:flags}=await cdp.send('Browser.getBrowserCommandLine');
  assert.ok(!flags.some(x=>x==='--disable-web-security'||x==='--disable-site-isolation-trials'||(/--disable-features=/.test(x)&&/IsolateOrigins|site-per-process/.test(x))));
  console.log('Chromium',browser.version(),'OS sandbox disabled',flags.includes('--no-sandbox'));await cdp.detach();
 }else console.log(engine,browser.version(),'default Playwright flags');
 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();
 const outside=[];
 await context.route('**/*',route=>{
  const origin=new URL(route.request().url()).origin;
  if(origin===server.parentOrigin||origin===server.assetOrigin||origin===wrongHost)return route.continue();
  outside.push(route.request().url());return route.abort();
 });
 await page.goto(server.parentOrigin);await page.waitForFunction(()=>!!window.research);
 assert.equal(server.assetRequests.length,0);
 assert.ok(!server.hostRequests.some(x=>x.path==='/runner.mjs'||x.path==='/config.mjs'));
 const cookies=await context.cookies(server.parentOrigin);
 assert.ok(cookies.some(c=>c.name==='synthetic_parent'&&c.value==='present'&&c.httpOnly));
 assert.equal((await context.cookies(server.assetOrigin)).length,0);
 const run=(source,input={})=>page.evaluate(({source,input})=>window.research.run({source,n:4,fixture:'synthetic',...input}),{source,input});
 // Even the generic local diagnostic host cannot request value capture
 // on arbitrary code, a nonempty fixture, or caller-selected variable names.
 for(const input of [
  {source:'print(1)',fixture:'',n:4,trace:LESSON_VALUES_MODE},
  {source:LESSON_SOURCE,fixture:'synthetic',n:4,trace:LESSON_VALUES_MODE},
  {source:LESSON_SOURCE,fixture:'',n:4,trace:LESSON_VALUES_MODE,names:['total']},
 ]){
  assert.deepEqual(await page.evaluate(input=>window.research.run(input),input),{status:'invalid'});
 }
 const exotic=await page.evaluate(async({source,trace})=>{
  const input={source,fixture:'',n:4,trace};let reads=0;
  const revoked=Proxy.revocable(input,{});revoked.revoke();
  const bad=[Object.defineProperty({...input,names:['total']},'trace',{enumerable:false}),
   Object.defineProperty({...input},'names',{value:['total']}),{...input,[Symbol()]:true},
   Object.create(input),Object.assign(Object.create({names:['total']}),input),
   ...['source','fixture','n','trace'].map(key=>Object.defineProperty({...input},key,{get(){reads++;return input[key]}})),
   revoked.proxy,new Proxy(input,{ownKeys(){throw Error('keys')}}),
   new Proxy(input,{getOwnPropertyDescriptor(){throw Error('descriptor')}}),
   new Proxy(input,{getPrototypeOf(){throw Error('prototype')}})];
  const results=[];for(const value of bad)results.push(await window.research.run(value));
  return {statuses:results.map(x=>x.status),reads};
 },{source:LESSON_SOURCE,trace:LESSON_VALUES_MODE});
 assert.equal(exotic.reads,0);
 assert.deepEqual(exotic.statuses,Array(13).fill('invalid'));
 assert.equal(server.assetRequests.length,0,'value mode refusal before asset fetch');

 const start=performance.now(),first=await run("import sys\nprint(sys.version_info[:3])\nprint(sum(range(n)))\nprint(open('/lesson/input.txt').read())");
 console.log('first',JSON.stringify(first),'total ms',Math.round(performance.now()-start),server.assetRequests);
 assert.equal(first.status,'result');assert.equal(first.output,'(3, 14, 11)\n6\nsynthetic\n');assert.equal(first.imports,42);assert.ok(first.maxBlocked);
 assert.deepEqual(server.assetRequests.filter(x=>x.cors).map(x=>x.accepted).sort(),['frame.html','python.zip','worker.js']);
 assert.equal(server.assetRequests.filter(x=>x.accepted==='frame.html'&&!x.cors).length,1);
 assert.ok(server.assetRequests.every(x=>x.accepted&&!x.hasCookie&&!x.hasAuthorization&&x.site==='cross-site'));
 console.log('stage: initial guest/cookie policy PASS');
 const denied=await run("import os\nmarker=42\nprint(open('/lesson/input.txt').read())\ntry:\n    open('/lesson/new.txt','w')\nexcept OSError:\n    print('write denied')\ntry:\n    import socket\n    socket.socket().connect(('127.0.0.1',12345))\nexcept Exception:\n    print('socket denied')\ntry:\n    import js\nexcept ImportError:\n    print('js absent')");
 assert.equal(denied.output,'synthetic\nwrite denied\nsocket denied\njs absent\n');
 const fresh=await run("import os\nprint('marker' in globals(),os.path.exists('/lesson/new.txt'))\nprint(open('/lesson/input.txt').read())",{fixture:'second'});
 assert.equal(fresh.output,'False False\nsecond\n');
 assert.equal(server.assetRequests.filter(x=>x.cors).length,3,'verified assets fetched only once per runner');
 // A second opaque window with the exact same nonce arrives first; a
 // wrong-origin message from the real host arrives too. Neither gets the input.
 console.log('stage: guest fresh state/IO denial PASS');
 const frameUrl=server.assetBase+'frame.html';let navCount=0;
 await page.route(frameUrl,async route=>{if(route.request().isNavigationRequest()&&++navCount===1)await new Promise(r=>setTimeout(r,500));await route.continue()});
 const spoof=await page.evaluate(async()=>{
  let rogue;const seen={rogue:false,host:false};
  const listen=e=>{if(e.data?.kind==='opaque-ready'){
   if(e.source===rogue?.contentWindow)seen.rogue=true;
   if(e.source===window)seen.host=true;
  }};
  addEventListener('message',listen);
  const promise=window.research.run({source:'print("correct frame")',fixture:'',n:1});
  try{
   for(let i=0;i<100&&!document.querySelector('iframe');i++)await new Promise(r=>setTimeout(r,10));
   const real=document.querySelector('iframe'),id=new URL(real.src).hash.slice(1);
   rogue=document.createElement('iframe');rogue.hidden=true;rogue.sandbox='allow-scripts';rogue.referrerPolicy='no-referrer';rogue.src=real.src;document.body.append(rogue);
   window.postMessage({kind:'opaque-ready',id},location.origin);
   return {result:await promise,seen};
  }finally{rogue?.remove();removeEventListener('message',listen)}
 });
 await page.unroute(frameUrl);assert.deepEqual(spoof.seen,{rogue:true,host:true});assert.equal(spoof.result.output,'correct frame\n');
 console.log('stage: wrong window and origin PASS');
 // Keep the real guest busy while probing browser primitives in its opaque frame.
 // These are trusted Playwright diagnostic scripts, NOT Python-to-JavaScript access.
 await page.locator('#source').fill('while True: pass');await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status').textContent==='Executing');
 const frame=page.frames().find(f=>f.url().startsWith(frameUrl));assert.ok(frame);
 const countBeforeProbe=server.assetRequests.length;
 const boundaries=await frame.evaluate(async url=>{
  let parentDOM=false,network=false;
  const storage={indexedDB:false,local:false,session:false,cookie:false,cache:false,opfs:false};
  try{void parent.document.body;parentDOM=true}catch{}
  try{indexedDB.open('test');storage.indexedDB=true}catch{}
  try{localStorage.setItem('synthetic','1');storage.local=true}catch{}
  try{sessionStorage.setItem('synthetic','1');storage.session=true}catch{}
  try{document.cookie='synthetic_opaque=1';storage.cookie=document.cookie.includes('synthetic_opaque')}catch{}
  try{await caches.open('synthetic');storage.cache=true}catch{}
  try{await navigator.storage.getDirectory();storage.opfs=true}catch{}
  try{await fetch(url,{mode:'no-cors',signal:AbortSignal.timeout(1200)});network=true}catch(e){if(e.name==='TimeoutError')throw Error('frame fetch probe timed out')}
  const js='(async()=>{const r={opaque:origin==="null",storage:{indexedDB:false,cache:false,opfs:false},network:false,script:false};try{indexedDB.open("test");r.storage.indexedDB=true}catch{}try{await caches.open("synthetic");r.storage.cache=true}catch{}try{await navigator.storage.getDirectory();r.storage.opfs=true}catch{}try{await fetch('+JSON.stringify(url)+',{mode:"no-cors"});r.network=true}catch{}try{importScripts('+JSON.stringify(url)+');r.script=true}catch{}postMessage(r)})()';
  const blob=URL.createObjectURL(new Blob([js],{type:'text/javascript'}));
  const worker=new Worker(blob);URL.revokeObjectURL(blob);
  const workerResult=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('probe timeout')),1500);worker.onmessage=e=>{clearTimeout(timer);resolve(e.data)};worker.onerror=()=>{clearTimeout(timer);reject(Error('probe error'))}}).finally(()=>worker.terminate());
  return {opaque:origin==='null',parentDOM,storage,network,workerResult};
 },server.assetBase+'worker.js?guest-probe=1');
 assert.deepEqual(boundaries,{opaque:true,parentDOM:false,storage:{indexedDB:false,local:false,session:false,cookie:false,cache:false,opfs:false},network:false,
  workerResult:{opaque:true,storage:{indexedDB:false,cache:false,opfs:false},network:false,script:false}});
 console.log('stage: opaque browser primitives PASS');
 assert.equal(server.assetRequests.length,countBeforeProbe,'opaque frame/Worker cannot reach even the approved asset server');
 await page.locator('#stop').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='stopped');
 assert.equal(await page.locator('iframe').count(),0);
 const loop=await run('while True: pass');assert.deepEqual(loop,{status:'timeout',phase:'worker'});
 assert.equal(await page.locator('iframe').count(),0);
 await page.locator('#source').fill('print("<script>synthetic</script>")');await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='result');
 assert.equal(await page.locator('#output').textContent(),'<script>synthetic</script>\n');assert.equal(await page.locator('#output script').count(),0);

 console.log('stage: Stop, deadline, text output PASS');
 // Fail-closed HTTP policy, independent of browser's refusal to send credentials.
 const h={Origin:server.parentOrigin,'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'cors','Sec-Fetch-Dest':'empty'};
 for(const headers of [{...h,Cookie:'synthetic=present'},{...h,Authorization:'Bearer synthetic'},{...h,Origin:'http://localhost:1'},{...h,Referer:server.parentOrigin+'/'}])
  assert.equal(await request(server.assetBase+'worker.js',headers),404);
 assert.equal(await request(server.assetBase+'worker.js?probe=1',h),404);
 assert.equal(await request(server.assetBase+'worker.js',h,'POST'),404);
 // CORS and iframe framing cannot be authorized by a neighboring localhost port.
 console.log('stage: strict HTTP rejection PASS');
 const otherServer=http.createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><p>Unapproved host</p>')});
 await new Promise(resolve=>otherServer.listen(0,'127.0.0.1',resolve));wrongHost='http://localhost:'+otherServer.address().port;
 let wrong;
 try{
  wrong=await context.newPage();await wrong.addInitScript(()=>{window.ready=false;addEventListener('message',e=>{if(e.data?.kind==='opaque-ready')window.ready=true})});
  await wrong.goto(wrongHost,{waitUntil:'domcontentloaded',timeout:10000});
  console.log('stage: unapproved host loaded');
  assert.equal(await wrong.evaluate(async url=>{try{await fetch(url,{signal:AbortSignal.timeout(2000)});return false}catch(e){if(e.name==='TimeoutError')throw e;return true}},server.assetBase+'worker.js'),true);
  assert.ok(server.assetRequests.some(x=>x.origin===wrongHost&&!x.accepted),'actual wrong-origin CORS denied');
  const failed=[],navigated=[],responses=[];
  wrong.on('requestfailed',r=>{if(r.url()===frameUrl)failed.push(r.failure()?.errorText??'unknown')});
  wrong.on('framenavigated',f=>{if(f!==wrong.mainFrame())navigated.push(f.url())});
  wrong.on('response',r=>{if(r.url()===frameUrl)responses.push(r.headers()['content-security-policy']??'')});
  const navBefore=server.assetRequests.filter(x=>x.accepted==='frame.html'&&!x.cors).length;
  await wrong.evaluate(url=>{const frame=document.createElement('iframe');frame.id='rogue';frame.sandbox='allow-scripts';frame.referrerPolicy='no-referrer';frame.src=url+'#'+crypto.randomUUID();document.body.append(frame)},frameUrl);
  await wrong.waitForTimeout(1000);
  // Firefox can leave a CSP-blocked subframe in an unfinished navigation;
  // wait on observed request/frame events, not the subframe's load/evaluate.
  assert.equal(await wrong.evaluate(()=>window.ready),false);
  console.log('stage: unapproved frame browser events',{failed,navigated,responses});
  assert.ok(failed.length>0||navigated.some(url=>url.startsWith('about:neterror')||url.startsWith('chrome-error:')),
   'browser must report a failed unapproved frame navigation');
  assert.ok(responses.some(policy=>policy.includes('frame-ancestors '+server.parentOrigin)));
  assert.ok(!navigated.some(url=>url.startsWith(frameUrl)),'unapproved frame loaded');
  assert.equal(server.assetRequests.filter(x=>x.accepted==='frame.html'&&!x.cors).length,navBefore+1,'actual unapproved navigation reached frame CSP');
  await wrong.evaluate(()=>document.getElementById('rogue')?.remove());
 }finally{await wrong?.close();await new Promise(resolve=>{otherServer.close(resolve);otherServer.closeAllConnections()})}
 console.log('stage: wrong-origin CORS/frame ancestry PASS');
 // Hash, exposed encoding, and CORS assertions use actual browser fetch behavior;
 // each new page has an empty cache and must fail before creating an iframe.
 for(const mode of ['wrong-cors','hidden-encoding','gzip','wrong-length','tamper']){
  const p=await context.newPage();let intercepted=false;
  await p.route(server.assetBase+'worker.js',async route=>{
   // route.fetch() is a Playwright HTTP client, not a browser CORS request and
   // lacks the required fetch metadata. Fulfil at the network boundary using
   // the exact already-verified installed package bytes; change one property.
   intercepted=true;
   const headers={'access-control-allow-origin':server.parentOrigin,'access-control-expose-headers':'Content-Encoding, Content-Length, Content-Type',
    'content-encoding':'identity','content-type':'text/javascript'};
   let body=Buffer.from(server.workerBytes);
   if(mode==='wrong-cors')headers['access-control-allow-origin']='http://localhost:1';
   if(mode==='hidden-encoding')delete headers['access-control-expose-headers'];
   if(mode==='gzip'){headers['content-encoding']='gzip';body=gzipSync(body)}
   if(mode==='tamper'){body=Buffer.from(body);body[0]^=1}
   headers['content-length']=String(body.length+(mode==='wrong-length'?1:0));
   await route.fulfill({status:200,headers,body});
  });
  await p.goto(server.parentOrigin);
  const result=await p.evaluate(()=>window.research.run({source:'print(1)',fixture:'',n:1}));
  assert.equal(intercepted,true,mode);
  assert.equal(result.status,'error',mode);assert.equal(await p.locator('iframe').count(),0);await p.close();console.log('stage: response mutation rejected',mode);
 }
 const stopped=await page.evaluate(async()=>{const controller=new AbortController(),promise=window.research.run({source:'print(1)',fixture:'',n:1},{signal:controller.signal});controller.abort();return promise});
 assert.deepEqual(stopped,{status:'stopped'});
 assert.deepEqual(outside,[]);assert.ok(server.assetRequests.filter(x=>x.accepted).every(x=>!x.hasCookie&&!x.hasAuthorization));
 console.log(JSON.stringify({engine,version:browser.version(),firstMs:first.compiledMs+first.runMs,archiveBytes:LIMITS.archiveBytes,distinctSites:true,originSpoofDenied:true,opaqueFrameAndWorker:true,corsAndHeaderDenied:true,credentialsDenied:true,explicitRunStopFreshState:true},null,2));
}finally{await browser?.close();await server.close()}
