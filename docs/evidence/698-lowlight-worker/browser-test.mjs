import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';

const root=path.resolve('dist'), requested=[];
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json'};
const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://local').pathname;
  const p=path.resolve(root,'.'+name);
  if(!p.startsWith(root+path.sep)||!fs.existsSync(p)||!fs.statSync(p).isFile()){res.writeHead(404);res.end();return;}
  requested.push(name);
  res.setHeader('Content-Type',types[path.extname(p)]??'application/octet-stream');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.end(fs.readFileSync(p));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const options={headless:true};
if(process.env.USE_SPARTICUZ==='1') {
  const {default:Chromium}=await import('@sparticuz/chromium');
  Object.assign(options,{executablePath:await Chromium.executablePath(),args:Chromium.args});
}
let browser;
try {
  browser=await chromium.launch(options);
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  const external=[];
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/') ? route.continue() : (external.push(route.request().url()),route.abort()));
  const workers=()=>requested.filter(x=>/\/assets\/highlight-worker-.*\.js$/.test(x));
  const bytes=arr=>[...new Set(arr)].filter(s=>s.endsWith('.js')).map(s=>fs.readFileSync(path.join(root,s))).reduce((n,b)=>n+b.length,0);
  await page.goto(origin+'/plain.html');
  await page.waitForFunction(()=>document.querySelector('#result').textContent.includes('ordinary document'));
  const baseline=bytes(requested); assert.equal(workers().length,0);
  requested.length=0;
  await page.goto(origin+'/index.html');await page.waitForFunction(()=>!!window.research);
  const noLanguageInitial=bytes(requested);assert.equal(workers().length,0);
  const fence=(lang,code)=>'\x60\x60\x60'+lang+'\n'+code+'\n\x60\x60\x60';
  const normal='def greet(name: str) -> str:\n    # comment\n    return f"Hello {name}"';
  const plainCases=[
    'Ordinary prose with inline `print(2)` and a calculator-free page.',
    fence('',normal), fence('javascript','const x = 1'), fence('python active',normal),
    fence('python arbitrary metadata',normal), fence('Python',normal),
    fence('python','x'.repeat(193)), fence('python',Array.from({length:82},()=> 'x').join('\n')),
    fence('python','f"'+('{"'.repeat(8191)))
  ];
  for(const markdown of plainCases){
    const res=await page.evaluate(async markdown=>({result:await window.research.renderHighlighted(markdown),plain:window.research.renderActive(markdown).html}),markdown);
    assert.equal(res.result.html,res.plain);assert.equal(res.result.stats.workers,0);
  }
  assert.equal(workers().length,0,'no worker assets for all non-eligible documents');
  const payload=normal+'\n    # <script>alert(1)</script> {{x}} 😀';
  const input=fence('python',payload)+'\n\n'+fence('py','x = "hello"')+'\n\n'+fence('python active',payload);
  await page.locator('#source').fill(input);await page.locator('#render').click();
  await page.waitForFunction(()=>!document.querySelector('#render').disabled && document.querySelector('#status').textContent);
  const stats=JSON.parse(await page.locator('#status').textContent());
  assert.deepEqual(stats,{eligible:2,highlighted:2,workers:1,fallback:0});
  assert.equal(workers().length,1);
  const html=await page.locator('#result').innerHTML();
  assert.ok(html.includes('active-code-keyword')&&html.includes('active-code-string')&&html.includes('active-code-comment'));
  assert.equal(await page.locator('#result script').count(),0);
  const equality=await page.evaluate(input=>{
    const temp=document.createElement('div');temp.innerHTML=window.research.renderActive(input).html;
    return [...temp.querySelectorAll('pre code')].map(x=>x.textContent);
  },input);
  assert.deepEqual(await page.locator('#result pre code').allTextContents(),equality);
  assert.equal(await page.locator('#result pre').nth(2).locator('span').count(),0);
  const selection=await page.evaluate(()=>{
    const range=document.createRange();range.selectNodeContents(document.querySelector('#result pre code'));
    const s=getSelection();s.removeAllRanges();s.addRange(range);return s.toString();
  });
  const plainSelection=await page.evaluate(input=>{
    const temp=document.createElement('div');temp.innerHTML=window.research.renderActive(input).html;document.body.append(temp);
    const range=document.createRange();range.selectNodeContents(temp.querySelector('pre code'));
    const s=getSelection();s.removeAllRanges();s.addRange(range);const text=s.toString();
    s.removeAllRanges();temp.remove();return text;
  },input);
  assert.equal(selection,plainSelection,'native selection behavior matches the plain renderer');
  const colorLight=await page.locator('.active-code-keyword').first().evaluate(el=>getComputedStyle(el).color);
  await page.emulateMedia({colorScheme:'dark'});
  const colorDark=await page.locator('.active-code-keyword').first().evaluate(el=>getComputedStyle(el).color);
  assert.notEqual(colorLight,colorDark);
  assert.equal(await page.locator('#result pre').first().evaluate(el=>getComputedStyle(el).overflowX),'auto');
  // Synthetic malicious/failing Worker response: host must not emit arbitrary classes or text.
  const forged=await page.evaluate(async markdown=>{
    class Fake extends EventTarget {
      constructor(segments){super();this.segments=segments;}
      postMessage(data){this.dispatchEvent(new MessageEvent('message',{data:{id:data.id,segments:this.segments(data.source)}}));}
      terminate(){}
    }
    const vectors=[s=>[['evil',s]],s=>[['keyword',s+'!']],s=>Array.from({length:513},()=>[null,'x'])];
    return Promise.all(vectors.map(segments=>window.research.renderHighlighted(markdown,{},()=>new Fake(segments))));
  },fence('python',normal));
  for(const r of forged){assert.equal(r.stats.highlighted,0);assert.equal(r.stats.fallback,1);}
  const unavailable=await page.evaluate(markdown=>window.research.renderHighlighted(markdown,{},()=>{throw Error('Worker unavailable')}),fence('python',normal));
  assert.equal(unavailable.stats.highlighted,0);assert.equal(unavailable.stats.fallback,1);
  const stress=fence('python',Array.from({length:10},()=> 'f"'+('{"'.repeat(90))).join('\n'));
  const stressResult=await page.evaluate(async markdown=>({result:await window.research.renderHighlighted(markdown),plain:window.research.renderActive(markdown).html}),stress);
  assert.equal(stressResult.result.stats.eligible,1);
  assert.equal(stressResult.result.stats.highlighted,0,'token amplification falls back to plain');
  assert.equal(stressResult.result.html,stressResult.plain);
  const mixed=fence('calc','x = 2')+'\n\n:value[x]\n\n'+fence('python','# {{x}}\nprint(3)');
  const paired=await page.evaluate(async markdown=>{
    const r=await window.research.renderHighlighted(markdown), a=document.createElement('div'),b=document.createElement('div');
    a.innerHTML=r.html;b.innerHTML=window.research.renderActive(markdown).html;
    for(const n of [...a.querySelectorAll('pre code span')])n.replaceWith(...n.childNodes);
    return {same:a.innerHTML===b.innerHTML,stats:r.stats};
  },mixed);
  assert.ok(paired.same);assert.equal(paired.stats.highlighted,1);
  const timed=await page.evaluate(async markdown=>{
    let responsive=false,terminated=0;
    setTimeout(()=>{responsive=true},25);
    const start=performance.now();
    const r=await window.research.renderHighlighted(markdown,{},()=>{
      const worker=new Worker('./stall-worker.mjs',{type:'module'});
      const terminate=worker.terminate.bind(worker);
      worker.terminate=()=>{terminated++;terminate();};
      return worker;
    });
    return {...r,responsive,terminated,ms:performance.now()-start};
  },fence('python',normal));
  assert.ok(timed.responsive && timed.terminated===1 && timed.ms<1800);
  assert.equal(timed.stats.highlighted,0);assert.equal(timed.stats.fallback,1);
  const many=await page.evaluate(async markdown=>window.research.renderHighlighted(markdown),Array.from({length:10},(_,i)=>fence('python','print('+i+')')).join('\n\n'));
  assert.equal(many.stats.eligible,8);assert.ok(many.stats.highlighted<=8&&many.stats.workers===1);
  const offline=await context.newPage();const offlineRequests=[];
  await offline.route('**/*',route=>{offlineRequests.push(route.request().url());return route.abort()});
  // Demonstrates serialization of already colored static HTML, not the actual TypeBridge exporter.
  await offline.setContent('<!doctype html><meta charset="utf-8"><style>'+fs.readFileSync('style.css','utf8')+'</style>'+html);
  assert.deepEqual(await offline.locator('pre code').allTextContents(),equality);
  assert.ok(await offline.locator('.active-code-keyword').count()>0);
  assert.deepEqual(offlineRequests,[]);assert.deepEqual(external,[]);
  const workerAsset=workers()[0];const workerFile=fs.readFileSync(path.join(root,workerAsset));
  console.log(JSON.stringify({baseline,noLanguageInitial,initialDelta:noLanguageInitial-baseline,
    workerBytes:workerFile.length,workerGzip:gzipSync(workerFile).length,stats,timedMs:timed.ms,many:many.stats,selection:true,offline:true},null,2));
} finally {await browser?.close();server.close();}
