import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {serve} from './server.mjs';
const server=await serve();const opts={headless:true,args:['--enable-automation']};
if(process.env.USE_SPARTICUZ==='1'){const {default:c}=await import('@sparticuz/chromium');Object.assign(opts,{executablePath:await c.executablePath()})} // intentionally NOT c.args: disables web security/site isolation
let browser,secondServer;
try{
  browser=await chromium.launch(opts);
  const cdp=await browser.newBrowserCDPSession();
  const {arguments:flags}=await cdp.send('Browser.getBrowserCommandLine');
  assert.ok(!flags.some(x=>x==='--disable-web-security'||x==='--disable-site-isolation-trials'||(/--disable-features=/.test(x)&&/IsolateOrigins|site-per-process/.test(x))));
  console.log('Chromium',browser.version(),'web security enabled; OS sandbox disabled',flags.includes('--no-sandbox'));await cdp.detach();
  const context=await browser.newContext({viewport:{width:390,height:844}}),external=[],allowed=[server.hostOrigin,server.runnerOrigin];
  await context.route('**/*',route=>{
    const u=route.request().url();
    if(allowed.some(origin=>u.startsWith(origin+'/')))return route.continue();
    external.push(u);return route.abort();
  });
  const page=await context.newPage();
  page.on('console',m=>{if(m.type()==='error')console.log('browser:',m.text().slice(0,250))});
  page.on('pageerror',e=>console.log('page error:',String(e)));
  await page.goto(server.hostOrigin);await page.waitForFunction(()=>!!window.research);
  assert.equal(server.requested.filter(x=>x.origin==='runner').length,0);
  await page.locator('#source').fill('print(99)');await page.locator('#n').fill('5');await page.locator('#n').fill('4');
  assert.equal(server.requested.filter(x=>x.origin==='runner').length,0,'input edits do not start a runner');
  await page.evaluate(()=>localStorage.setItem('synthetic-host-only','marker'));
  const run=(source,options={})=>page.evaluate(({source,options})=>window.research.run({source,n:4,fixture:'synthetic',trace:false,probe:false,...options}),{source,options});
  const first=await run("print(sum(range(n)))\nprint(open('/lesson/input.txt').read())\nimport js, pyodide_js\nprint('js', hasattr(js,'fetch'), hasattr(js,'indexedDB'), hasattr(js,'document'), hasattr(js,'postMessage'))\nprint('pyodide_js',hasattr(pyodide_js,'_module'),hasattr(pyodide_js,'loadPackage'))",{probe:true});
  console.log('first',JSON.stringify(first));console.log('probe requests',server.requested.filter(x=>x.path.includes('probe')||x.query));
  assert.equal(first.status,'ok');
  assert.ok(first.output.startsWith('6\nsynthetic\n'));
  const bridge=await run(`import pyodide_js as p
import js
print("visible globals", hasattr(js,"fetch"), hasattr(js,"indexedDB"))
print("runtime API",hasattr(p,"_module"),hasattr(p,"loadPackage"),hasattr(p,"registerJsModule"))
print("HEAP",p._module.HEAPU8.buffer.byteLength)
try:
    a=p._module.HEAPU8.constructor.new(1024*1024)
    print("JS allocation",a.byteLength)
except Exception as e:
    print("JS allocation blocked",type(e).__name__)
b=bytearray(2*1024*1024)
print("Python allocation",len(b))`);
  console.log('bridge',JSON.stringify(bridge));
  const network=await run(`import pyodide_js as p
try:
    from pyodide.http import pyfetch
    await pyfetch("${server.runnerOrigin}/controlled-probe")
    print("UNEXPECTED fetch")
except Exception as e:
    print("pyfetch blocked",type(e).__name__)
try:
    import urllib.request
    urllib.request.urlopen("${server.hostOrigin}/controlled-probe")
    print("UNEXPECTED urllib")
except Exception as e:
    print("urllib blocked",type(e).__name__)
try:
    import micropip
    print("UNEXPECTED micropip")
except ImportError:
    print("micropip absent")
try:
    await p.loadPackage("numpy")
    try:\n        import numpy\n        print("UNEXPECTED package import")\n    except ImportError:\n        print("package import absent")
except Exception as e:
    print("package blocked",type(e).__name__)`);
  console.log('network',JSON.stringify(network));console.log('actual probes',server.requested.filter(x=>x.path.includes('probe')||x.query));console.log('external',external);

  const expected={sameFetchBlocked:true,hostFetchBlocked:true,xhrBlocked:true,websocketBlocked:true,scriptBlocked:true,childWorkerBlocked:true,importScriptsBlocked:true,evalBlocked:true,storageAvailable:true,storageReused:false,assetQueryImportFailed:true};
  assert.deepEqual(first.diagnostics,expected);
  assert.match(first.output,/js False False False False/);
  assert.match(bridge.output,/JS allocation 1048576/);assert.match(bridge.output,/Python allocation 2097152/);
  assert.match(network.output,/pyfetch blocked/);assert.match(network.output,/urllib blocked/);assert.match(network.output,/micropip absent/);
  assert.match(network.output,/package import absent/);assert.doesNotMatch(network.output,/UNEXPECTED/);
  const reused=await run("print('fresh runtime')",{probe:true});
  assert.equal(reused.diagnostics.storageReused,true);
  console.log('same runner origin storage persisted across Workers');
  secondServer=await serve();allowed.push(secondServer.hostOrigin,secondServer.runnerOrigin);
  const secondPage=await context.newPage();await secondPage.goto(secondServer.hostOrigin);await secondPage.waitForFunction(()=>!!window.research);
  const freshOrigin=await secondPage.evaluate(()=>window.research.run({source:'print(1)',n:1,fixture:'',trace:false,probe:true}));
  assert.equal(freshOrigin.status,'ok');assert.equal(freshOrigin.diagnostics.storageAvailable,true);assert.equal(freshOrigin.diagnostics.storageReused,false);
  await secondPage.close();console.log('distinct local runner origin did not see old storage marker');
  const opaque=await page.evaluate(origin=>new Promise(resolve=>{
    const frame=document.createElement('iframe');frame.sandbox='allow-scripts';frame.src=origin+'/opaque.html';
    const timer=setTimeout(()=>{removeEventListener('message',listener);frame.remove();resolve({timeout:true})},1500);
    const listener=e=>{if(e.origin==='null'&&e.source===frame.contentWindow&&e.data?.kind==='opaque-probe'){clearTimeout(timer);removeEventListener('message',listener);frame.remove();resolve(e.data)}};
    addEventListener('message',listener);document.body.append(frame);
  }),server.runnerOrigin);
  assert.deepEqual(opaque,{kind:'opaque-probe',storageBlocked:true,workerBlocked:true});console.log('opaque',opaque);
  const write=await run("marker=7\nopen('/lesson/prior.txt','w').write('marker')\nprint(open('/lesson/input.txt').read())",{fixture:'first'});
  assert.equal(write.output,'first\n');
  const read=await run("import os\nprint('marker' in globals(),os.path.exists('/lesson/prior.txt'))\nprint(open('/lesson/input.txt').read())",{fixture:'second'});
  assert.equal(read.output,'False False\nsecond\n');
  const bad=await run('print(1)',{n:101});assert.equal(bad.status,'error');assert.match(bad.error,/Invalid typed input/);
  const many=await run("print('x'*10000)\nprint('tail')");assert.equal(many.status,'ok');assert.equal(many.truncated,true);assert.ok(many.output.length<=4096);
  const traced=await run("total=0\nfor i in range(100):\n    total+=i\nprint(total)",{trace:true});
  assert.equal(traced.status,'ok');assert.equal(traced.output,'4950\n');assert.equal(traced.traceTruncated,true);assert.ok(traced.trace.length>1&&traced.trace.length<=32);
  console.log('trace',traced.trace.length,'truncated',traced.traceTruncated);
  const timeout=await run('while True: pass');assert.equal(timeout.status,'timeout');assert.equal(timeout.error,'Execution deadline');
  assert.equal(await page.locator('iframe').count(),0);
  // Reject valid-looking messages from the host origin and a different runner frame.
  await page.evaluate(origin=>{
    window.syntheticRunId=null;window.syntheticSpoofs=0;
    addEventListener('message',e=>{if(e.origin===origin&&e.data?.kind==='evaluating')window.syntheticRunId=e.data.id;if(e.data?.kind==='result'&&e.data?.output==='forged')window.syntheticSpoofs++});
    const rogue=document.createElement('iframe');rogue.id='rogue';rogue.hidden=true;rogue.src=origin+'/';document.body.append(rogue);
  },server.runnerOrigin);
  await page.waitForFunction(()=>document.querySelector('#rogue')?.contentWindow);
  // Exercise actual Run/Stop and origin/source boundary while synthetic Python is looping.
  await page.locator('#source').fill('while True: pass');await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Running');
  const runnerFrames=page.frames().filter(f=>f.url()===server.runnerOrigin+'/');
  assert.equal(runnerFrames.length,2);
  const frame=runnerFrames[1],rogueFrame=runnerFrames[0];
  const boundary=await frame.evaluate(()=>{
    let dom=false,storage=false;try{void parent.document.body;dom=true}catch{}try{void parent.localStorage.getItem('synthetic-host-only');storage=true}catch{}
    return {parentDOMReadable:dom,parentStorageReadable:storage,runnerCookie:document.cookie};
  });
  assert.deepEqual(boundary,{parentDOMReadable:false,parentStorageReadable:false,runnerCookie:''});
  const id=await page.evaluate(()=>window.syntheticRunId);
  assert.ok(id);
  const forged={kind:'result',id,status:'ok',output:'forged',error:'',truncated:false,trace:[],traceTruncated:false,initMs:0,runMs:0,memoryBytes:0,diagnostics:null};
  await page.evaluate(forged=>window.postMessage(forged,location.origin),forged);
  await rogueFrame.evaluate(({forged,host})=>parent.postMessage(forged,host),{forged,host:server.hostOrigin});
  await page.waitForFunction(()=>window.syntheticSpoofs===2);
  assert.equal(await page.locator('#status').textContent(),'Running');assert.equal(await page.locator('#output').textContent(),'');
  await page.locator('#rogue').evaluate(el=>el.remove());
  await page.locator('#stop').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='stopped');
  assert.equal(await page.locator('iframe').count(),0);
  await page.locator('#source').fill('total=0\\nfor i in range(n):\\n    total+=i\\nprint(total)'.replaceAll('\\n','\n'));
  await page.locator('#trace').check();
  await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='ok');
  assert.equal(await page.locator('#output').textContent(),'6\n');assert.ok(await page.locator('#next').isEnabled());
  const before=await page.locator('#position').textContent();await page.locator('#next').click();
  assert.notEqual(await page.locator('#position').textContent(),before);await page.locator('#prev').click();assert.equal(await page.locator('#position').textContent(),before);
  await page.locator('#reset').click();assert.equal(await page.locator('#output').textContent(),'');
  // Synthetic malformed Worker response and an independently timed-out inert frame.
  const workerUrl=server.runnerOrigin+'/worker.mjs';await page.route(workerUrl,r=>r.fulfill({contentType:'text/javascript',body:'self.onmessage=()=>{self.postMessage({kind:"bogus"});self.postMessage({kind:"bogus"});self.postMessage({kind:"bogus"})}'}));
  const badWorker=await run('print(1)');assert.equal(badWorker.error,'Invalid worker message');assert.equal(await page.locator('iframe').count(),0);
  await page.unroute(workerUrl);
  const frameUrl=server.runnerOrigin+'/';await page.route(frameUrl,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><p>inert synthetic frame</p>'}));
  const outerStart=performance.now(),outer=await run('print(1)');assert.equal(outer.error,'Host absolute deadline');assert.equal(await page.locator('iframe').count(),0);
  console.log('outer deadline elapsed ms',Math.round(performance.now()-outerStart));await page.unroute(frameUrl);
  const controlled=server.requested.filter(x=>['/controlled-probe','/probe-worker.mjs','/probe-script.mjs'].includes(x.path));
  assert.deepEqual(controlled,[]);assert.deepEqual(external,[]);
  assert.equal(server.requested.filter(x=>x.query==='?synthetic-probe=1').length,2);
  assert.ok(server.requested.filter(x=>x.origin==='runner').every(x=>!x.cookie.includes('synthetic_host')));
  // Separate trusted warm-cache check without Playwright routing (which disables HTTP cache).
  const cacheContext=await browser.newContext(),cachePage=await cacheContext.newPage();
  const observed=[];cacheContext.on('request',req=>observed.push(req.url()));
  const countAssets=()=>server.requested.filter(x=>x.origin==='runner'&&x.path.startsWith('/assets/')&&!x.query).length;
  await cachePage.goto(server.hostOrigin);await cachePage.waitForFunction(()=>!!window.research);
  const cacheRun=()=>cachePage.evaluate(()=>window.research.run({source:'print(1)',n:1,fixture:'',trace:false,probe:false}));
  let startCount=countAssets();const cacheCold=await cacheRun();let coldRequests=countAssets()-startCount;
  const beforeWarm=server.requested.length;startCount=countAssets();const cacheWarm=await cacheRun();let warmRequests=countAssets()-startCount;
  const warmPaths=server.requested.slice(beforeWarm).filter(x=>x.path.startsWith('/assets/')).map(x=>x.path);
  assert.equal(cacheCold.status,'ok');assert.equal(cacheWarm.status,'ok');assert.ok(observed.every(u=>allowed.some(o=>u.startsWith(o+'/'))));
  await cacheContext.close();console.log('trusted warm-cache', {coldRequests,warmRequests,warmPaths,coldInitMs:cacheCold.initMs,warmInitMs:cacheWarm.initMs});
  console.log(JSON.stringify({coldInitMs:first.initMs,repeatInitMs:bridge.initMs,linearBytes:first.memoryBytes,traceEvents:traced.trace.length,opaque,boundary,external:external.length,controlled:controlled.length,stop:true,recovery:true},null,2));
}finally{await browser?.close();server.close();secondServer?.close()}
