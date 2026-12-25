import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const npm=(args,cwd=process.cwd())=>execFileSync('npm',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']});
const sha=data=>createHash('sha256').update(data).digest('hex');
const root=mkdtempSync(join(tmpdir(),'python-wasi-pack-'));
try{
 const first=join(root,'first'),second=join(root,'second'),consumer=join(root,'consumer');
 for(const folder of [first,second,consumer])mkdirSync(folder);
 const metadata=JSON.parse(readFileSync('package.json','utf8'));assert.equal(metadata.private,true);
 const allowed=new Set([...metadata.files,'package.json']);
 const a=JSON.parse(npm(['pack','--ignore-scripts','--json','--pack-destination',first]))[0];
 const b=JSON.parse(npm(['pack','--ignore-scripts','--json','--pack-destination',second]))[0];
 assert.deepEqual(new Set(a.files.map(file=>file.path)),allowed);
 assert.ok(a.files.every(file=>!/\.(?:zip|wasm|tgz)$/i.test(file.path)));
 assert.ok(a.size<150000);
 const tar=join(first,a.filename);assert.equal(sha(readFileSync(tar)),sha(readFileSync(join(second,b.filename))));
 writeFileSync(join(consumer,'package.json'),JSON.stringify({private:true,type:'module',name:'consumer',version:'0.0.0'}));
 npm(['install','--ignore-scripts','--offline','--no-audit','--no-fund',tar],consumer);
 const test=String.raw`
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createPythonRunner} from 'active-md-experimental-python-wasi';
import * as assetAPI from 'active-md-experimental-python-wasi/assets';
const {loadPythonAssets}=assetAPI;
assert.deepEqual(Object.keys(assetAPI),['loadPythonAssets']);
import artifact from 'active-md-experimental-python-wasi/artifact.json' with {type:'json'};
const sha=data=>createHash('sha256').update(data).digest('hex');
globalThis.fetch=()=>{throw Error('Unexpected fetch')};
assert.deepEqual(await createPythonRunner().run({source:'print(1)',fixture:'',n:1}),{status:'disabled'});
assert.equal(loadPythonAssets({archivePath:'/missing',enabled:false}),null);
assert.throws(()=>createPythonRunner({enabled:true,assetBase:'https://activepress.example/',workerSHA:'a'.repeat(64),frameSHA:'b'.repeat(64)}),/loopback/);
globalThis.location={origin:'https://activepress.example',href:'https://activepress.example/page'};
assert.throws(()=>createPythonRunner({enabled:true,assetBase:'/',workerSHA:'a'.repeat(64),frameSHA:'b'.repeat(64)}),/loopback-only/);
globalThis.location={origin:'http://127.0.0.1:1234',href:'http://127.0.0.1:1234/page'};
assert.throws(()=>createPythonRunner({enabled:true,assetBase:'https://activepress.example/',workerSHA:'a'.repeat(64),frameSHA:'b'.repeat(64)}),/loopback-only/);
assert.equal(typeof createPythonRunner({enabled:true,assetBase:'/',workerSHA:'a'.repeat(64),frameSHA:'b'.repeat(64)}).run,'function');
assert.throws(()=>loadPythonAssets({enabled:true,origin:'http://127.0.0.1:1234',assetBase:'https://activepress.example/',archivePath:'/missing'}),/loopback-only/);
await assert.rejects(import('active-md-experimental-python-wasi/assets.mjs'),/not defined by "exports"/);
const dedicatedBase='http://127.0.0.1:4321/immutable/python-wasi/'+artifact.sha256+'/';
const dedicatedHost='http://localhost:1234';
globalThis.location={origin:dedicatedHost,href:dedicatedHost+'/lesson'};
const dedicatedConfig={enabled:true,dedicatedLoopback:true,assetBase:dedicatedBase,workerSHA:'a'.repeat(64),frameSHA:'b'.repeat(64)};
assert.equal(typeof createPythonRunner(dedicatedConfig).run,'function');
assert.throws(()=>createPythonRunner({...dedicatedConfig,dedicatedLoopback:false}),/loopback-only/);
assert.throws(()=>createPythonRunner({...dedicatedConfig,assetBase:'https://activepress.example/'}),/loopback-only/);
assert.throws(()=>loadPythonAssets({enabled:true,dedicatedLoopback:true,origin:dedicatedHost,assetBase:dedicatedBase+'?q=1',archivePath:'/missing'}),/loopback-only/);


assert.throws(()=>loadPythonAssets({enabled:true,origin:'https://activepress.example',assetBase:'/',archivePath:'/missing'}),/loopback-only/);
const pkg=path.join(process.cwd(),'node_modules/active-md-experimental-python-wasi');
const manifest=JSON.parse(fs.readFileSync(path.join(pkg,'dist/asset-manifest.json'),'utf8'));
assert.deepEqual(manifest.archive,artifact);
for(const [name,entry] of Object.entries(manifest.files)){
 const data=fs.readFileSync(path.join(pkg,'dist',name));assert.equal(data.length,entry.bytes);assert.equal(sha(data),entry.sha256);
}
const worker=path.join(pkg,'dist/worker-bundle.js'),original=fs.readFileSync(worker),altered=Buffer.from(original);altered[0]^=1;fs.writeFileSync(worker,altered);
assert.throws(()=>loadPythonAssets({enabled:true,origin:'http://127.0.0.1:1234',assetBase:'/',archivePath:'/missing'}),/digest mismatch/);
fs.writeFileSync(worker,original);
const invalid=path.join(process.cwd(),'invalid-archive.zip');fs.writeFileSync(invalid,Buffer.alloc(artifact.archiveBytes));
assert.throws(()=>loadPythonAssets({enabled:true,origin:'http://127.0.0.1:1234',assetBase:'/',archivePath:invalid}),/digest mismatch/);
assert.throws(()=>loadPythonAssets({enabled:true,dedicatedLoopback:true,origin:dedicatedHost,assetBase:dedicatedBase,archivePath:invalid}),/digest mismatch/);
const notices=fs.readFileSync(path.join(pkg,'dist/THIRD-PARTY-NOTICES.txt'),'utf8');
for(const name of ['@bjorn3/browser_wasi_shim','fflate','@noble/hashes'])assert.ok(notices.includes(name));
console.log('consumer: default-off/no fetch, manifest, tampered worker and exact-size wrong archive rejected; dependency notices present');
`;
 writeFileSync(join(consumer,'test.mjs'),test);console.log(execFileSync(process.execPath,['test.mjs'],{cwd:consumer,encoding:'utf8'}));
 console.log(JSON.stringify({tarBytes:a.size,unpackedBytes:a.unpackedSize,files:a.files.map(f=>f.path),sha256:sha(readFileSync(tar)),repeatPackIdentical:true},null,2));
}finally{rmSync(root,{recursive:true,force:true})}
