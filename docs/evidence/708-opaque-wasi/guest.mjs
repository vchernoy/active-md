import {WASI, File, Directory, OpenFile, PreopenDirectory, ConsoleStdout, wasi} from '@bjorn3/browser_wasi_shim';
import {unzipSync} from 'fflate';

import {ARCHIVE_SHA,LIMITS,validInput,sha} from './limits.mjs';
export {ARCHIVE_SHA,LIMITS,validInput};
const enc=new TextEncoder(),dec=new TextDecoder();
const concat=arrays=>{const result=new Uint8Array(arrays.reduce((n,a)=>n+a.length,0));let i=0;for(const a of arrays){result.set(a,i);i+=a.length}return result};
function leb(n){const out=[];do{const b=n&127;n=Math.floor(n/128);out.push(b|(n?128:0))}while(n);return Uint8Array.from(out)}
// Research-only binary transformation of the exact verified release, never a distributed runtime.
// Production must build with explicit linker max-memory, not rely on rewriting a released binary.
export function capDefinedMemory(bytes){
  let pos=8,found=0;
  const read=()=>{let n=0,shift=0;for(;;){if(pos>=bytes.length||shift>28)throw Error('Invalid LEB');const x=bytes[pos++];n+=(x&127)*2**shift;if(!(x&128))return n;shift+=7}};
  const parts=[bytes.subarray(0,8)];
  while(pos<bytes.length){
    const start=pos,type=bytes[pos++],size=read(),end=pos+size;
    if(end>bytes.length)throw Error('Invalid section');
    if(type===5){
      if(++found!==1||read()!==1||read()!==0||read()!==640||pos!==end)throw Error('Unexpected memory section');
      const body=concat([leb(1),leb(1),leb(640),leb(LIMITS.maxPages)]);
      parts.push(Uint8Array.of(5),leb(body.length),body);
    }else parts.push(bytes.subarray(start,end));
    pos=end;
  }
  if(found!==1)throw Error('Missing defined memory');
  return concat(parts);
}
const permitted=new Set('args_get args_sizes_get environ_get environ_sizes_get clock_res_get clock_time_get fd_advise fd_close fd_datasync fd_fdstat_get fd_fdstat_set_flags fd_filestat_get fd_pread fd_prestat_get fd_prestat_dir_name fd_read fd_readdir fd_seek fd_sync fd_tell fd_write path_filestat_get path_open proc_exit sched_yield random_get'.split(' '));
const denied=new Set('fd_filestat_set_size fd_filestat_set_times fd_pwrite path_create_directory path_filestat_set_times path_link path_readlink path_remove_directory path_rename path_symlink path_unlink_file poll_oneoff sock_accept sock_recv sock_send sock_shutdown'.split(' '));
function knownImports(module){
  const imports=WebAssembly.Module.imports(module);
  if(imports.length!==permitted.size+denied.size||new Set(imports.map(x=>x.name)).size!==imports.length||imports.some(x=>x.module!=='wasi_snapshot_preview1'||x.kind!=='function'||(!permitted.has(x.name)&&!denied.has(x.name))))throw Error('Unexpected guest imports; review this artifact');
  return imports;
}
function makeLib(entries){
  const root=new Map();
  for(const [name,data] of Object.entries(entries)){
    if(name==='python.wasm'||name.endsWith('/'))continue;
    if(!name.startsWith('lib/'))throw Error('Unexpected archive path');
    const parts=name.slice(4).split('/');
    if(parts.some(p=>!p||p==='.'||p==='..'||p.includes('\\')))throw Error('Invalid path');
    let dir=root;
    for(const part of parts.slice(0,-1)){
      if(!dir.has(part))dir.set(part,new Directory(new Map()));
      const d=dir.get(part);if(!(d instanceof Directory))throw Error('Archive path collision');dir=d.contents;
    }
    if(dir.has(parts.at(-1)))throw Error('Duplicate archive path');
    dir.set(parts.at(-1),new File(data,{readonly:true}));
  }
  return root;
}
const wrapper="import sys\nn=int(sys.argv[1])\nwith open('/lesson/source.py', encoding='utf-8') as f: source=f.read()\nexec(compile(source,'lesson.py','exec'), {'__name__':'__main__','n':n})";
// Strictly mediated imports for this exact preview1 command; no forwarded unknown functions.
export function createImportPolicy(host,names,{outputBytes,onTruncated}) {
  const imports=Object.create(null),state={hostCalls:0,denials:0};
  const deny=()=>{state.denials++;return wasi.ERRNO_NOTCAPABLE};
  const validRange=(p,n)=>{p=p>>>0;n=n>>>0;return p+n<=host.inst.exports.memory.buffer.byteLength};
  const ptr4=p=>validRange(p,4),ptr8=p=>validRange(p,8);
  const path=(p,n)=>validRange(p,n)&&(n>>>0)<=512;
  const asciiBytes=values=>values.reduce((n,v)=>n+v.length+1,0);
  function vectorBytes(ptr,count){
    ptr=ptr>>>0;count=count>>>0;
    if(count>64||!validRange(ptr,count*8))return null;
    const view=new DataView(host.inst.exports.memory.buffer);let total=0;
    for(let i=0;i<count;i++){
      const p=view.getUint32(ptr+i*8,true),n=view.getUint32(ptr+i*8+4,true);
      if(!validRange(p,n)||total+n>LIMITS.ioBytes)return null;total+=n;
    }return total;
  }
  for(const {name} of names){
    if(!permitted.has(name)&&!denied.has(name))throw Error('Unsupported import '+name);
    imports[name]=(...args)=>{
      if(++state.hostCalls>LIMITS.maxCalls)throw Error('Host call quota exceeded');
      if(denied.has(name))return deny();
      // Every pointer/length consumed by an allowed wrapper is checked before entering the shim.
      if(name==='args_sizes_get'||name==='environ_sizes_get'){if(!ptr4(args[0])||!ptr4(args[1]))return deny()}
      if(name==='args_get'||name==='environ_get'){
        const values=name==='args_get'?host.args:host.env;
        // Pinned shim counts code units in argv/env; keep them ASCII and pass Unicode in virtual files.
        if(values.some(v=>/[^\x00-\x7f]/.test(v))||!validRange(args[0],values.length*4)||!validRange(args[1],asciiBytes(values)))return deny();
      }
      if(name==='clock_res_get'&&!ptr8(args[1]))return deny();
      if(name==='clock_time_get'&&!ptr8(args[2]))return deny();
      if(name==='fd_fdstat_get'&&!validRange(args[1],24))return deny();
      if(name==='fd_filestat_get'&&!validRange(args[1],64))return deny();
      if(name==='fd_prestat_get'&&!ptr8(args[1]))return deny();
      if(name==='fd_prestat_dir_name'&&!path(args[1],args[2]))return deny();
      if(name==='fd_seek'&&!ptr8(args[3]))return deny();
      if(name==='fd_tell'&&!ptr8(args[1]))return deny();
      if(name.startsWith('fd_')&&(args[0]>>>0)>=LIMITS.maxFds)return deny();
      if(name==='path_open'){
        const [fd,flags,p,n,oflags,base,,,opened_ptr]=args;
        if((fd>>>0)>=LIMITS.maxFds||!path(p,n)||!ptr4(opened_ptr)||
          (oflags&~wasi.OFLAGS_DIRECTORY)!==0||(base&BigInt(wasi.RIGHTS_FD_WRITE))!==0n||host.fds.length>=LIMITS.maxFds)return deny();
      }
      if(name==='path_filestat_get'&&((args[0]>>>0)>=LIMITS.maxFds||!path(args[2],args[3])||!validRange(args[4],64)))return deny();
      if(name==='fd_readdir'&&(!validRange(args[1],args[2])||(args[2]>>>0)>LIMITS.ioBytes||!ptr4(args[4])))return deny();
      if(name==='random_get'&&(!validRange(args[0],args[1])||(args[1]>>>0)>65536))return deny();
      if(name==='fd_read'||name==='fd_pread'||name==='fd_write'){
        const size=vectorBytes(args[1],args[2]),resultPtr=name==='fd_pread'?args[4]:args[3];
        if(size===null||!ptr4(resultPtr))return deny();
        if(name==='fd_write'){
          if(args[0]!==1&&args[0]!==2)return deny();
          if(outputBytes()+size>LIMITS.outputBytes){onTruncated();return wasi.ERRNO_NOSPC}
        }
      }
      const call=host.wasiImport[name];
      if(typeof call!=='function')throw Error('Missing host function');
      return call(...args);
    };
  }
  return {imports,state};
}

export async function runGuest(archive,input,onCompiled=()=>{}){
  if(!(archive instanceof ArrayBuffer)||archive.byteLength!==LIMITS.archiveBytes||!validInput(input))throw Error('Invalid input or archive size');
  const begin=performance.now(),hash=await sha(archive);
  if(hash!==ARCHIVE_SHA)throw Error('Archive SHA-256 mismatch');
  const entries=unzipSync(new Uint8Array(archive)); // only after trusted, exact artifact hash
  if(Object.keys(entries).length!==583||Object.values(entries).reduce((n,a)=>n+a.length,0)!==LIMITS.unpackedBytes||entries['python.wasm']?.length!==30198962)throw Error('Unexpected archive contents');
  const module=await WebAssembly.compile(capDefinedMemory(entries['python.wasm']));
  const names=knownImports(module),lib=makeLib(entries);
  const stdout=[],stderr=[];let outputBytes=0,truncated=false;
  const capture=target=>data=>{if(outputBytes+data.length>LIMITS.outputBytes){truncated=true;throw Error('Output quota exceeded')};outputBytes+=data.length;target.push(data.slice())};
  const host=new WASI(['python','-B','-S','-c',wrapper,String(input.n)],['PYTHONHOME=/','PYTHONPATH=/lib'],[
    new OpenFile(new File(new Uint8Array(),{readonly:true})),new ConsoleStdout(capture(stdout)),new ConsoleStdout(capture(stderr)),
    new PreopenDirectory('/lib',lib),new PreopenDirectory('/lesson',new Map([
      ['source.py',new File(enc.encode(input.source),{readonly:true})],['input.txt',new File(enc.encode(input.fixture),{readonly:true})]
    ]))],{debug:false});
  const {imports,state}=createImportPolicy(host,names,{outputBytes:()=>outputBytes,onTruncated:()=>{truncated=true}});
  let inst,exit=null,error='',maxBlocked=false;
  const compiledMs=performance.now()-begin;onCompiled();
  const start=performance.now();
  try{
    inst=await WebAssembly.instantiate(module,{wasi_snapshot_preview1:imports});
    exit=host.start(inst);
  }catch(e){error=String(e).slice(0,512)}
  let finalPages=0;
  if(inst){
    finalPages=inst.exports.memory.buffer.byteLength/65536;
    // Engine check, no allocation: ask for one page beyond the declared cap.
    try{inst.exports.memory.grow(LIMITS.maxPages-finalPages+1)}catch{maxBlocked=true}
  }
  return {exit,error,output:dec.decode(concat(stdout)),stderr:dec.decode(concat(stderr)),truncated,...state,compiledMs,runMs:performance.now()-start,finalPages,maxBlocked,imports:names.length};
}
