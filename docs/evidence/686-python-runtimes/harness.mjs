import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY??'playwright');
const cwd=process.cwd();
const assets={py:path.join(cwd,"node_modules/pyodide"),mp:path.join(cwd,"node_modules/@micropython/micropython-webassembly-pyscript")};
const requested=new Map();
const server=http.createServer((req,res)=>{
  const u=new URL(req.url,"http://local");
  res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'none'; img-src 'none'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader("Cache-Control","no-store");
  if(u.pathname==="/"){res.setHeader("Content-Type","text/html");return res.end("<!doctype html><title>Offline Python research</title><p>Local test only.</p>")}
  let file;
  if(u.pathname==="/worker.mjs") file=path.join(cwd,"worker.mjs");
  else if(/^\/replay\.(html|mjs|css)$/.test(u.pathname)||u.pathname==="/replay-data.json"){file=path.join(cwd,u.pathname.slice(1));res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'");}
  else {let m=/^\/(py|mp)\/([A-Za-z0-9_.-]+)$/.exec(u.pathname);if(!m){res.writeHead(404);return res.end()}file=path.join(assets[m[1]],m[2]);}
  if(!fs.existsSync(file)){res.writeHead(404);return res.end()}
  const bytes=fs.readFileSync(file);requested.set(u.pathname,(requested.get(u.pathname)??0)+bytes.length);
  res.setHeader("Content-Type", file.endsWith(".mjs")?"text/javascript":file.endsWith(".wasm")?"application/wasm":file.endsWith(".json")?"application/json":file.endsWith(".css")?"text/css":file.endsWith(".html")?"text/html":"application/octet-stream");
  res.end(bytes);
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));const origin="http://127.0.0.1:"+server.address().port;
const browserOptions={headless:true};
if(process.env.USE_SPARTICUZ==="1"){
  const {default:Chromium}=await import(process.env.CHROMIUM_ENTRY??"@sparticuz/chromium");
  Object.assign(browserOptions,{executablePath:await Chromium.executablePath(),args:Chromium.args});
}
let browser=await chromium.launch(browserOptions);
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});
 let external=0;
 await context.route("**/*",route=>{const u=route.request().url();if(u.startsWith(origin+"/"))return route.continue();external++;return route.abort()});
 const page=await context.newPage();await page.goto(origin);
 async function task(data,timeout=15000){return page.evaluate(({data,timeout})=>new Promise(resolve=>{
   const start=performance.now(),worker=new Worker("/worker.mjs",{type:"module"});let ready;
   let timer=setTimeout(()=>{worker.terminate();resolve({ok:false,timeout:true,ready,total:performance.now()-start})},timeout);
   worker.onerror=e=>{clearTimeout(timer);worker.terminate();resolve({ok:false,error:e.message,ready,total:performance.now()-start})};
   worker.onmessage=e=>{if(e.data.phase==="ready"){ready=e.data;if(data.task==="loop"){clearTimeout(timer);timer=setTimeout(()=>{worker.terminate();resolve({ok:false,timeout:true,ready,total:performance.now()-start})},1500);}return;}clearTimeout(timer);worker.terminate();resolve({...e.data,ready,total:performance.now()-start})};
   worker.postMessage(data);
 }),{data,timeout});}
 const cases=JSON.parse(fs.readFileSync("cases.json","utf8"));
 const corpus=Object.fromEntries(["README.md","tools/examples.py","tools/test_examples.py"].map(p=>[p,fs.readFileSync("corpus/"+p,"utf8")]));
 const mode=process.argv[2]??"probe";
 let output={};
 if(mode==="replay"){
  await page.goto(origin+"/replay.html"); await page.waitForFunction(()=>document.querySelector("#position").textContent.includes("1/66"));
  await page.locator("#next").click(); const second=await page.locator("#position").textContent();
  await page.locator("#timeline").focus();await page.keyboard.press("End"); const final=await page.locator("#position").textContent();
  const stdout=await page.locator("#output").textContent();await page.locator("#prev").click();const back=await page.locator("#position").textContent();
  await page.locator("#reset").click(); const reset=await page.locator("#position").textContent();
  if(!second.includes("2/66")||!final.includes("66/66")||stdout!=="6 3 24 handled"||!back.includes("65/66")||!reset.includes("1/66")) throw Error("replay mismatch");
  console.log("replay mobile/keyboard",second,final,stdout,back,reset); output={second,final,stdout,back,reset};
 }else if(mode==="warm"){
  for(const runtime of ["pyodide","micro","microtrace"]){let r=await task({runtime,task:"warm"});const a=(r.samples??[]).sort((a,b)=>a-b);console.log(runtime,"warm calls",a.length,"median ms",a[Math.floor(a.length/2)]);output[runtime]=r;}
 }else if(mode==="bound"){
  for(const runtime of ["pyodide","micro"]){let a=await task({runtime,task:"bound",n:4});let b=await task({runtime,task:"bound",n:5});let c=await task({runtime,task:"bound",n:99});console.log(runtime,"typed copied 4/5",a.out,b.out,"invalid",c.ok,c.error);output[runtime]={a,b,c};}
 }else if(mode==="probe"){
  for(const runtime of ["pyodide","micro","microtrace"]){requested.clear();let r=await task({runtime,task:"info"});console.log(runtime,JSON.stringify(r),Object.fromEntries(requested));output[runtime]=r}
 }else if(mode==="compile"){
  for(const runtime of ["pyodide","micro","microtrace"]){let r=await task({runtime,task:"compile",programs:cases.map(c=>({number:c.number,code:c.code}))},25000);console.log(runtime,"compile count",r.compile?.filter(x=>x.ok).length,"failures",r.compile?.filter(x=>!x.ok).map(x=>x.number),r.error);output[runtime]=r}
 }else if(mode==="smoke"){
  const loadWheels=process.env.WHEELS ? fs.readdirSync(assets.py).filter(x=>x.endsWith(".whl")) : null;
  const r=await task({runtime:"pyodide",task:"smoke",corpus,loadWheels,deterministicClock:process.env.FIX_CLOCK==="1"},60000);console.log("smoke",JSON.stringify(r).slice(0,16000));output.pyodide=r;
 }else if(mode==="cases"||mode==="microcases"||mode==="clock"){
  for(const runtime of mode==="cases"?["pyodide","micro"]:["micro"]){let answers=[];for(const c of cases){if(c.notCaptured||(mode==="clock"?![8,21].includes(c.number):c.mocked))continue;const r=await task({runtime,task:"case",caseData:c},18000);const out=r.out??"";
    const normal=s=>s?.replace(/\r\n/g,"\n").replace(/\s+$/,"");
    const fileEqual=Object.entries(c.after??{}).map(([p,b64])=>[p,r.files?.[p]===b64]);
    answers.push({number:c.number,optional:c.optional,ok:r.ok,stdoutEqual:normal(out)===normal(c.result),fileEqual,elapsed:r.elapsed,init:r.init,memory:r.memory,error:r.error,err:r.err,out:out.slice(0,300),expected:c.result?.slice(0,300),timeout:r.timeout});
    console.log(runtime,c.number,r.ok?"ran":"failed",normal(out)===normal(c.result)?"stdout=reference":"stdout different",r.error?.split("\n").slice(-2).join(" ").slice(0,120)??"");
  }output[runtime]=answers; }
 }else if(mode==="trace"){
  for(const runtime of ["pyodide","micro","microtrace"]){let r=await task({runtime,task:"trace",traceCode:fs.readFileSync("trace-demo.py","utf8")}); console.log(runtime,JSON.stringify(r).slice(0,10000));output[runtime]=r;}
 }else if(mode==="importProbe"){
  for(const runtime of ["pyodide","micro"]){
    const programs=cases.map(c=>({number:c.number, imports:[...new Set([...c.code.matchAll(/^(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)].map(m=>m[1]??m[2]))]}));
    const loadWheels=runtime==="pyodide"?fs.readdirSync(assets.py).filter(x=>x.endsWith(".whl")):null;
    const r=await task({runtime,task:"importProbe",programs,loadWheels},30000); console.log(runtime,"import probe",r.ok,r.imports?.flatMap(x=>x.modules.filter(m=>!m[1]).map(m=>[x.number,m[0]])).slice(0,100));output[runtime]=r;
  }
 }else if(mode==="memory"){
  for(const runtime of ["pyodide","micro","microtrace"]){let r=await task({runtime,task:"memory"}); console.log(runtime,"allocation",r.ok,"before",r.ready?.memory,"after",r.memory,r.error); output[runtime]=r;}
 }else if(mode==="bridge"){
  for(const runtime of ["pyodide","micro","microtrace"]){let r=await task({runtime,task:"bridge"});let o=await task({runtime,task:"outputLimit"});console.log(runtime,JSON.stringify(r).slice(0,1000), "output limit", o.ok,o.error?.slice(-100),o.out?.length);output[runtime]={bridge:r,output:o};}
 }else if(mode==="packages"){
  let wheels=fs.readdirSync(assets.py).filter(x=>x.endsWith(".whl"));
  let r=await task({runtime:"pyodide",task:"packages",packages:wheels},30000); console.log("packages",JSON.stringify(r).slice(0,3000));output.pyodide=r;
 }else if(mode==="isolation"){
  for(const runtime of ["pyodide","micro","microtrace"]){let a=await task({runtime,task:"fresh"});let b=await task({runtime,task:"freshCheck"});let loop=await task({runtime,task:"loop"},15000);console.log(runtime,"fresh",a.out,b.out,"timeout",loop.timeout,"ready",loop.ready);output[runtime]={a,b,loop};}
 }
 output.externalRequests=external; fs.writeFileSync("result-"+mode+".json",JSON.stringify(output,null,2));
} finally{await browser.close();server.close()}
