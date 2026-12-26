// Local-only actual packed consumer + exact official guest; no production host.
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {serveDedicated} from './dedicated-server.mjs';

const server=await serveDedicated({archivePath:process.env.PYTHON_ARCHIVE,lesson:true});
const engine=process.env.BROWSER??'chromium';
const launcher={chromium,firefox,webkit}[engine];
assert.ok(launcher);
const opts={headless:true};
if(engine==='chromium')opts.args=['--enable-automation'];
if(process.env.USE_SPARTICUZ==='1'&&engine==='chromium'){
  const {default:c}=await import('@sparticuz/chromium');
  opts.executablePath=await c.executablePath();
}
let browser;
try{
  browser=await launcher.launch(opts);
  if(engine==='chromium'){
    const cdp=await browser.newBrowserCDPSession(),{arguments:flags}=await cdp.send('Browser.getBrowserCommandLine');
    assert.ok(!flags.some(x=>x==='--disable-web-security'||x==='--disable-site-isolation-trials'||(/--disable-features=/.test(x)&&/IsolateOrigins|site-per-process/.test(x))));
    console.log('Chromium',browser.version(),'OS sandbox disabled',flags.includes('--no-sandbox'));await cdp.detach();
  }else console.log(engine,browser.version(),'default Playwright flags');
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const outside=[],pageErrors=[];
  await context.route('**/*',route=>{
    const origin=new URL(route.request().url()).origin;
    if(origin===server.parentOrigin||origin===server.assetOrigin)return route.continue();
    outside.push(origin);return route.abort();
  });
  const page=await context.newPage();
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.goto(server.parentOrigin);
  const status=expected=>page.waitForFunction(x=>document.querySelector('#status').textContent===x,expected);
  const text=id=>page.locator('#'+id).textContent();
  const click=id=>page.locator('#'+id).click();
  const source=await text('source');
  assert.equal(source,'total = 0\nfor value in range(1, n + 1):\n    total += value\nprint(total)');
  assert.equal(await page.evaluate(()=>typeof window.research),'undefined','lesson has no arbitrary-run research global');
  assert.equal(server.assetRequests.length,0);
  assert.ok(!server.hostRequests.some(x=>['/runner.mjs','/config.mjs'].includes(x.path)));
  assert.ok(await page.locator('#next').isDisabled());
  for(const invalid of ['','0.5','101','-1']){
    await page.locator('#n').fill(invalid);await click('run');await status('Choose an integer from 0 to 100.');
  }
  assert.equal(server.assetRequests.length,0);
  assert.ok(!server.hostRequests.some(x=>['/runner.mjs','/config.mjs'].includes(x.path)));
  await click('reset');await status('Idle');

  // Abort during the lazy JS import: no obsolete guest creation, even if the
  // trusted local import subsequently completes.
  let importing=false;
  await page.route(server.parentOrigin+'/runner.mjs',async route=>{
    importing=true;await new Promise(r=>setTimeout(r,700));await route.continue().catch(()=>{});
  });
  await click('run');
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Loading');
  for(let i=0;i<100&&!importing;i++)await page.waitForTimeout(20);
  assert.equal(importing,true);
  await click('stop');await status('Stopped');
  await page.waitForTimeout(1000);
  assert.equal(importing,true);
  assert.equal(server.assetRequests.length,0);assert.equal(await page.locator('iframe').count(),0);
  await page.unroute(server.parentOrigin+'/runner.mjs');

  // Actual cold guest, exact trace lines and recorded replay. The oracle is
  // the four-line lesson's explicit loop semantics, no guest introspection.
  const start=performance.now();
  await click('run');await status('Complete');
  console.log('fixed lesson first complete ms',Math.round(performance.now()-start));
  assert.equal(await text('output'),'10\n');assert.equal(await text('errors'),'');
  assert.equal(await text('source'),source);
  assert.deepEqual(server.assetRequests.filter(r=>r.cors).map(r=>r.accepted).sort(),['frame.html','python.zip','worker.js']);
  assert.equal(await page.locator('iframe').count(),0);
  const beforeReplay=server.assetRequests.length;
  const expectReplay=async lines=>{
    for(let i=0;i<lines.length;i++){
      const line=lines[i];
      assert.equal(await text('position'),`Event ${i+1} of ${lines.length} · line ${line}`);
      assert.equal(await text('line'),source.split('\n')[line-1]);
      if(i+1<lines.length)await click('next');
    }
    assert.ok(await page.locator('#next').isDisabled());
  };
  await expectReplay([1,2,3,2,3,2,3,2,3,2,4]);
  await click('previous');
  assert.equal(await text('position'),'Event 10 of 11 · line 2');
  await click('first');assert.equal(await text('position'),'Event 1 of 11 · line 1');
  if(process.env.LESSON_SCREENSHOT)await page.screenshot({path:process.env.LESSON_SCREENSHOT,fullPage:true});
  assert.ok(await page.locator('#previous').isDisabled());assert.ok(await page.locator('#first').isDisabled());
  assert.equal(server.assetRequests.length,beforeReplay,'replay does not rerun Python');
  await page.locator('#n').fill('0');
  assert.equal(await text('output'),'');assert.equal(await text('position'),'');
  assert.equal(server.assetRequests.length,beforeReplay,'input change does not run Python');
  await click('run');await status('Complete');
  assert.equal(await text('output'),'0\n');await expectReplay([1,2,4]);
  await page.locator('#n').fill('100');await click('run');await status('Complete');
  assert.equal(await text('output'),'5050\n');
  assert.match(await text('trace-note'),/at most 64 line events/);
  assert.equal(await text('position'),'Event 1 of 64 · line 1');
  assert.equal(server.assetRequests.filter(r=>r.cors).length,3,'verified bytes reused only within the lesson');

  // Reset clears the result, input, replay and runner cache. Stop during
  // fresh asset preflight, then prove the next explicit Run recovers.
  await click('reset');await status('Idle');
  assert.equal(await page.locator('#n').inputValue(),'4');
  assert.equal(await text('output'),'');assert.ok(await page.locator('#next').isDisabled());
  let held=false;
  await page.route(server.assetBase+'python.zip',async route=>{
    held=true;await new Promise(r=>setTimeout(r,900));await route.continue().catch(()=>{});
  });
  await click('run');
  for(let i=0;i<100&&!held;i++)await page.waitForTimeout(20);
  assert.equal(held,true);await click('stop');await status('Stopped');
  assert.equal(await page.locator('iframe').count(),0);assert.equal(await text('output'),'');
  await page.waitForTimeout(1100);await page.unroute(server.assetBase+'python.zip');
  await click('run');await status('Complete');assert.equal(await text('output'),'10\n');

  // Tampered bytes fail closed in the actual package before creating a frame.
  const bad=await context.newPage();
  bad.on('pageerror',error=>pageErrors.push(error.message));
  let tampered=false;
  await bad.route(server.assetBase+'worker.js',async route=>{
    tampered=true;const body=Buffer.from(server.workerBytes);body[0]^=1;
    await route.fulfill({status:200,body,headers:{
      'content-type':'text/javascript','content-length':String(body.length),'content-encoding':'identity',
      'access-control-allow-origin':server.parentOrigin,
      'access-control-expose-headers':'Content-Encoding, Content-Length, Content-Type',
    }});
  });
  await bad.goto(server.parentOrigin);await bad.locator('#run').click();
  await bad.waitForFunction(()=>document.querySelector('#status').textContent==='Runner unavailable');
  assert.equal(tampered,true);assert.equal(await bad.locator('iframe').count(),0);
  assert.equal(await bad.locator('#output').textContent(),'');
  assert.equal(await bad.locator('#position').textContent(),'');
  await bad.close();
  assert.deepEqual(outside,[]);assert.deepEqual(pageErrors,[]);
  assert.ok(server.assetRequests.filter(x=>x.accepted).every(x=>!x.hasCookie&&!x.hasAuthorization&&x.site==='cross-site'));
  console.log('Fixed lesson UI: explicit Run, invalid input, import/preflight Stop, replay, limit, reset, no automatic execution, tamper failure PASS');
}finally{await browser?.close();await server.close()}
