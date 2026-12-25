import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {unzipSync,zipSync} from 'fflate';
import {ARCHIVE_SHA,LIMITS} from './limits.mjs';
import {capDefinedMemory} from './guest.mjs';
const zip=fs.readFileSync('python.zip');
assert.equal(zip.length,LIMITS.archiveBytes);
assert.equal(createHash('sha256').update(zip).digest('hex'),ARCHIVE_SHA);
const entries=unzipSync(zip),w=entries['python.wasm'];
assert.equal(Object.values(entries).reduce((n,x)=>n+x.length,0),LIMITS.unpackedBytes);
const module=await WebAssembly.compile(w);
let p=8;const kept=[w.subarray(0,8)],removed=[];
function leb(){let n=0,s=0;for(;;){assert.ok(p<w.length&&s<=28);const b=w[p++];n+=(b&127)*2**s;if(!(b&128))return n;s+=7}}
while(p<w.length){
  const start=p,id=w[p++],size=leb(),end=p+size;
  assert.ok(end<=w.length);let name='';
  if(id===0){const n=leb();name=new TextDecoder().decode(w.subarray(p,p+n));}
  if(id===0&&name.startsWith('.debug_'))removed.push([name,end-start]);else kept.push(w.subarray(start,end));
  p=end;
}
const stripped=new Uint8Array(kept.reduce((n,x)=>n+x.length,0));p=0;
for(const x of kept){stripped.set(x,p);p+=x.length}
assert.ok(WebAssembly.validate(stripped));assert.ok(WebAssembly.validate(capDefinedMemory(w)));
entries['python.wasm']=stripped;
console.log(JSON.stringify({originalZip:zip.length,unpackedBytes:LIMITS.unpackedBytes,originalWasm:w.length,originalWasmGzip:gzipSync(w).length,removed,estimatedStrippedWasm:stripped.length,estimatedStrippedZip:zipSync(entries,{level:6}).length,imports:WebAssembly.Module.imports(module).map(x=>x.name)},null,2));
