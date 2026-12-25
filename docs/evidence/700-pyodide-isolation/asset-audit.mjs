import fs from 'node:fs';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {assets} from './assets.mjs';

const buffers=Object.keys(assets).map(name=>fs.readFileSync(new URL('node_modules/pyodide/'+name,import.meta.url)));
const wasm=buffers[2];let pos=8;
function leb(){
  let n=0,shift=0;
  for(;;){assert.ok(pos<wasm.length&&shift<=28);const x=wasm[pos++];n+=(x&127)*2**shift;if(!(x&128))return n;shift+=7;}
}
const memory=[];
while(pos<wasm.length){
  const type=wasm[pos++],size=leb(),end=pos+size;
  assert.ok(end<=wasm.length);
  if(type===5){
    const count=leb();
    for(let i=0;i<count;i++){const flags=leb();assert.equal(flags,1);memory.push({initialPages:leb(),maximumPages:leb()});}
  }
  pos=end;
}
assert.deepEqual(memory,[{initialPages:480,maximumPages:65536}]);
console.log(JSON.stringify({coreBytes:buffers.reduce((n,b)=>n+b.length,0),gzipBytes:buffers.reduce((n,b)=>n+gzipSync(b).length,0),memory},null,2));
