import assert from 'node:assert/strict';
import fs from 'node:fs';
import {unzipSync} from 'fflate';
import {wasi} from '@bjorn3/browser_wasi_shim';
import {createImportPolicy,LIMITS,validInput,runGuest,verifyDefinedMemory} from './guest.mjs';
import {validGuestResult} from './limits.mjs';
const memory=new WebAssembly.Memory({initial:2,maximum:2});
const host={inst:{exports:{memory}},args:['python','-B'],env:['PYTHONPATH=/lib'],fds:[{}, {}, {}, {}],wasiImport:Object.create(null)};
const names='args_get args_sizes_get environ_get environ_sizes_get clock_res_get clock_time_get fd_fdstat_get fd_filestat_get fd_prestat_get fd_prestat_dir_name fd_seek fd_tell fd_readdir random_get path_open path_filestat_get fd_write fd_read fd_pread fd_pwrite fd_filestat_set_size path_create_directory sock_send poll_oneoff sched_yield'.split(' ');
let called=0,output=0,truncated=false;
for(const n of names)host.wasiImport[n]=()=>{called++;return 0};
const {imports,state}=createImportPolicy(host,names.map(name=>({name})),{outputBytes:()=>output,onTruncated:()=>{truncated=true}});
const deny=(n,...args)=>{const before=called;assert.equal(imports[n](...args),wasi.ERRNO_NOTCAPABLE,n);assert.equal(called,before,n+' reached shim')};
const bad=-1;
deny('args_get',bad,0);deny('args_sizes_get',0,bad);deny('environ_get',0,bad);deny('environ_sizes_get',bad,0);
deny('clock_res_get',0,bad);deny('clock_time_get',0,0n,bad);
deny('fd_fdstat_get',0,bad);deny('fd_filestat_get',0,bad);deny('fd_prestat_get',0,bad);deny('fd_prestat_dir_name',0,0,513);
deny('fd_seek',0,0n,0,bad);deny('fd_seek',0,2n**63n-1n,0,0);deny('fd_seek',0,0n,9,0);deny('fd_tell',0,bad);deny('fd_readdir',0,0,1048577,0n,0);deny('fd_readdir',0,0,16,0n,bad);
deny('random_get',0,65537);deny('random_get',bad,1);deny('random_get',NaN,1);deny('random_get',0,Infinity);deny('random_get',0,1.5);
deny('path_filestat_get',3,0,0,513,0);deny('path_filestat_get',3,0,0,1,bad);
deny('path_open',3,0,0,513,0,0n,0n,0,0);deny('path_open',3,0,0,1,wasi.OFLAGS_CREAT,0n,0n,0,0);
deny('path_open',3,0,0,1,0,BigInt(wasi.RIGHTS_FD_WRITE),0n,0,0);deny('path_open',3,0,0,1,0,0n,0n,0,bad);
host.fds.length=LIMITS.maxFds;deny('path_open',3,0,0,1,0,0n,0n,0,0);host.fds.length=4;
deny('fd_read',0,0,65,0);deny('fd_pread',0,bad,1,0n,0);
deny('fd_write',1,bad,1,0);
const view=new DataView(memory.buffer);view.setUint32(0,1,true);view.setUint32(4,0xffffffff,true);
deny('fd_write',1,0,1,0);deny('fd_read',0,0,1,0);
view.setUint32(0,16,true);view.setUint32(4,32,true);
deny('fd_write',3,0,1,0);deny('fd_pread',0,0,1,0n,bad);deny('fd_write',1,0,1,bad);
output=4090;assert.equal(imports.fd_write(1,0,1,8),wasi.ERRNO_NOSPC);assert.ok(truncated);assert.equal(called,0);
output=0;assert.equal(imports.fd_write(1,0,1,8),0);assert.equal(called,1);
for(const n of ['fd_pwrite','fd_filestat_set_size','path_create_directory','sock_send','poll_oneoff'])deny(n);
assert.throws(()=>createImportPolicy(host,[{name:'arbitrary_js'}],{outputBytes:()=>0,onTruncated:()=>{}}),/Unsupported import/);
for(const n of [NaN,Infinity,-Infinity,-1,1.5,101])assert.equal(validInput({source:'',fixture:'',n}),false);
assert.equal(validInput({source:'',fixture:'',n:1,code:'unexpected'}),false);
while(state.hostCalls<LIMITS.maxCalls)imports.sched_yield();
assert.throws(()=>imports.sched_yield(),/Host call quota/);
// Deterministic malformed WASI pointer/size probes and cumulative copy budget.
const copyPolicy=createImportPolicy(host,[{name:'random_get'}],{outputBytes:()=>0,onTruncated:()=>{}});
for(let i=0;i<256;i++){
  const size=65536,pointer=memory.buffer.byteLength-i;
  assert.equal(copyPolicy.imports.random_get(pointer,size),wasi.ERRNO_NOTCAPABLE);
}
for(let i=0;i<256;i++)assert.equal(copyPolicy.imports.random_get(0,65536),0);
assert.equal(copyPolicy.imports.random_get(0,1),wasi.ERRNO_NOTCAPABLE);
const valid={trace:[],traceTruncated:false,exit:0,error:'',output:'ok',stderr:'',truncated:false,hostCalls:1,denials:0,compiledMs:1,runMs:1,finalPages:640,maxBlocked:true,imports:42};
assert.ok(validGuestResult(valid));for(const r of [{...valid,output:'x'.repeat(4097)},{...valid,hostCalls:Infinity},{...valid,imports:43},{...valid,trace:Array(65).fill(1)},{...valid,trace:[Infinity]},{...valid,trace:Array(1)},{...valid,unknown:'field'},{...valid,finalPages:1025}])assert.equal(validGuestResult(r),false);
await assert.rejects(runGuest(new ArrayBuffer(LIMITS.archiveBytes),{source:'print(1)',fixture:'',n:1}),/SHA-256 mismatch/);
console.log('Malformed pointer/vector/length, write/network/path/descriptor limits, input and host-call quota passed.');


const header=[0,97,115,109,1,0,0,0],memorySection=[5,6,1,1,128,5,128,8];
const minimal=Uint8Array.from([...header,...memorySection]);
assert.ok(WebAssembly.validate(minimal));assert.equal(verifyDefinedMemory(minimal),minimal);
const wasm=(...section)=>Uint8Array.from([...header,...section]);
for(const invalid of [wasm(5,4,1,0,128,5), // no maximum
  wasm(5,6,1,1,128,5,129,8), // larger maximum
  wasm(5,6,1,3,128,5,128,8), // shared memory
  wasm(...memorySection,...memorySection),wasm(),
  wasm(...memorySection,0,8,7,...new TextEncoder().encode('.debug_')),
  Uint8Array.from([1,97,115,109,1,0,0,0,...memorySection])]){
  assert.throws(()=>verifyDefinedMemory(invalid),/memory|debug|header/);
}
if(fs.existsSync('python.zip')){
const bytes=fs.readFileSync('python.zip'),raw=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
const runtime=unzipSync(bytes)['python.wasm'];assert.equal(verifyDefinedMemory(runtime),runtime);
const smoke=await runGuest(raw,{source:'import sys\nprint(sys.version_info[:3])\nprint(sum(range(n)))',fixture:'',n:4});
assert.equal(smoke.exit,0);assert.equal(smoke.output,'(3, 14, 11)\n6\n');assert.equal(smoke.maxBlocked,true);
console.log('Linked artifact Node smoke',JSON.stringify(smoke));
}else console.log('No local artifact: linked guest smoke not run');
