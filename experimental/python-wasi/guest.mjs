import {WASI, File, Directory, OpenFile, PreopenDirectory, ConsoleStdout, wasi} from '@bjorn3/browser_wasi_shim';
import {unzipSync} from 'fflate';

import {ARCHIVE_SHA,ARTIFACT,LIMITS,validInput,sha} from './limits.mjs';
import {LESSON_SOURCE,LESSON_VALUES_MODE,LESSON_VALUES_LIMIT,TRACE_BYTES_LIMIT,parseLessonValuesTrace} from './lesson-values.mjs';
export {ARCHIVE_SHA,LIMITS,validInput};
const enc=new TextEncoder(),dec=new TextDecoder();
const concat=arrays=>{const result=new Uint8Array(arrays.reduce((n,a)=>n+a.length,0));let i=0;for(const a of arrays){result.set(a,i);i+=a.length}return result};
// Raw I/O and returned UTF-8 text have separate bounds: a binary byte can decode
// to a three-byte replacement character. Keep whole code points of the visible
// stdout-then-stderr prefix rather than letting valid bounded raw output fail protocol.
export function boundedOutput(stdout,stderr,rawTruncated=false){
  let remaining=LIMITS.outputBytes,truncated=rawTruncated,exhausted=false;
  const decodePrefix=chunks=>{
    if(exhausted){if(chunks.some(chunk=>chunk.length))truncated=true;return ''}
    const text=dec.decode(concat(chunks));let units=0;
    for(const character of text){
      const cp=character.codePointAt(0);
      const bytes=cp<0x80?1:cp<0x800?2:cp<0x10000?3:4;
      if(bytes>remaining){truncated=true;exhausted=true;break}
      remaining-=bytes;units+=character.length;
    }
    return text.slice(0,units);
  };
  const output=decodePrefix(stdout),errorOutput=decodePrefix(stderr);
  return {output,stderr:errorOutput,truncated};
}

// Verify actual linker-enforced memory maximum; never rewrite the binary.
export function verifyDefinedMemory(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<8||![0,97,115,109,1,0,0,0].every((x,i)=>bytes[i]===x))throw Error('Invalid Wasm header');
  let pos=8,found=0;
  const read=()=>{let n=0,shift=0;for(;;){if(pos>=bytes.length||shift>28)throw Error('Invalid LEB');const x=bytes[pos++];n+=(x&127)*2**shift;if(!(x&128))return n;shift+=7}};
  while(pos<bytes.length){
    const type=bytes[pos++],size=read(),end=pos+size;
    if(end>bytes.length)throw Error('Invalid section');
    if(type===5&&(++found!==1||read()!==1||read()!==1||read()!==640||read()!==LIMITS.maxPages||pos!==end))throw Error('Unexpected defined memory limits');
    if(type===0){const nameLength=read();if(pos+nameLength>end)throw Error('Invalid custom section');if(dec.decode(bytes.subarray(pos,pos+nameLength)).startsWith('.debug_'))throw Error('Unexpected debug section')}
    pos=end;
  }
  if(found!==1)throw Error('Missing defined memory');
  return bytes;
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
// Optional illustrative line trace: guest can disable/forge it. Never a grading/security oracle.
const wrapper=`import sys
n=int(sys.argv[1])
with open('/lesson/source.py', encoding='utf-8') as f: source=f.read()
if sys.argv[2]=='1':
    import os
    events=[]
    overflow=False
    def tracer(frame,event,arg):
        global overflow
        if event=='line' and frame.f_code.co_filename=='lesson.py':
            if len(events)<64:
                events.append(frame.f_lineno)
            else:
                overflow=True
        return tracer
    sys.settrace(tracer)
    try:
        exec(compile(source,'lesson.py','exec'), {'__name__':'__main__','n':n})
    finally:
        sys.settrace(None)
        try:
            os.write(5, (str(events)+'\\n'+str(int(overflow))).encode('ascii'))
        except OSError:
            pass
else:
    exec(compile(source,'lesson.py','exec'), {'__name__':'__main__','n':n})
`;
// The value tracer is a separate, fixed-source-only experimental wrapper.
// No user-selected names, repr(), object serialization or arbitrary-code
// value tracing. Python line events occur before executing the line.
const lessonValuesWrapper=`import sys, os, json
n=int(sys.argv[1])
with open('/lesson/source.py', encoding='utf-8') as f: source=f.read()
if source!=${JSON.stringify(LESSON_SOURCE)}:
    raise ValueError('Unexpected lesson')
events=[]
overflow=False
capture_failed=False
def observed(local,name,lo,hi):
    if name not in local:
        return None
    value=local[name]
    if type(value) is not int or not lo<=value<=hi:
        raise ValueError('Unsupported lesson value')
    return value
def tracer(frame,event,arg):
    global overflow,capture_failed
    if event=='line' and frame.f_code.co_filename=='lesson.py':
        if len(events)<${LESSON_VALUES_LIMIT}:
            try:
                local=frame.f_locals
                initial=observed(local,'n',0,100)
                if initial!=n:
                    raise ValueError('Unexpected lesson input')
                events.append([frame.f_lineno,initial,observed(local,'total',0,n*(n+1)//2),observed(local,'value',1,n)])
            except Exception:
                capture_failed=True
                raise
        else:
            overflow=True
    return tracer
sys.settrace(tracer)
try:
    exec(compile(source,'lesson.py','exec'), {'__name__':'__main__','n':n})
finally:
    sys.settrace(None)
    if not capture_failed:
        try:
            os.write(5, (json.dumps(events,separators=(',',':'))+'\\n'+str(int(overflow))).encode('ascii'))
        except OSError:
            pass
`;
// Strictly mediated imports for this exact preview1 command; no forwarded unknown functions.
export function createImportPolicy(host,names,{outputBytes,onTruncated,traceBytes=()=>0,traceEnabled=false,onTraceTruncated=()=>{}}) {
  const imports=Object.create(null),state={hostCalls:0,denials:0};
  const deny=()=>{state.denials++;return wasi.ERRNO_NOTCAPABLE};
  const i32=x=>Number.isInteger(x)&&x>=-2147483648&&x<=4294967295;
  const validRange=(p,n)=>i32(p)&&i32(n)&&(p>>>0)+(n>>>0)<=host.inst.exports.memory.buffer.byteLength;
  const offset=x=>typeof x==='bigint'&&x>=-67108864n&&x<=67108864n;
  let ioTotal=0;
  const reserve=n=>{if(ioTotal+n>16777216)return false;ioTotal+=n;return true};
  const ptr4=p=>validRange(p,4),ptr8=p=>validRange(p,8);
  const path=(p,n)=>validRange(p,n)&&(n>>>0)<=512;
  const asciiBytes=values=>values.reduce((n,v)=>n+v.length+1,0);
  function vectorBytes(ptr,count){
    if(!i32(ptr)||!i32(count))return null;ptr=ptr>>>0;count=count>>>0;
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
      if(name==='fd_prestat_get'){if(!ptr8(args[1]))return deny();if(args[0]!==3&&args[0]!==4)return wasi.ERRNO_BADF}
      if(name==='fd_prestat_dir_name'&&!path(args[1],args[2]))return deny();
      if(name==='fd_seek'&&(!ptr8(args[3])||!offset(args[1])||![0,1,2].includes(args[2])))return deny();
      if(name==='fd_tell'&&!ptr8(args[1]))return deny();
      if(name.startsWith('fd_')&&(args[0]>>>0)>=LIMITS.maxFds)return deny();
      if(name==='path_open'){
        const [fd,flags,p,n,oflags,base,inherited,fdFlags,opened_ptr]=args;
        if((fd>>>0)>=LIMITS.maxFds||!path(p,n)||!ptr4(opened_ptr)||
          (oflags&~wasi.OFLAGS_DIRECTORY)!==0||typeof base!=='bigint'||typeof inherited!=='bigint'||(base&BigInt(wasi.RIGHTS_FD_WRITE))!==0n||fdFlags&1||host.fds.length>=LIMITS.maxFds)return deny();
      }
      if(name==='path_filestat_get'&&((args[0]>>>0)>=LIMITS.maxFds||!path(args[2],args[3])||!validRange(args[4],64)))return deny();
      if(name==='fd_readdir'&&(!validRange(args[1],args[2])||(args[2]>>>0)>LIMITS.ioBytes||!ptr4(args[4])||!reserve(args[2]>>>0)))return deny();
      if(name==='random_get'&&(!validRange(args[0],args[1])||(args[1]>>>0)>65536||!reserve(args[1]>>>0)))return deny();
      if(name==='fd_read'||name==='fd_pread'||name==='fd_write'){
        const size=vectorBytes(args[1],args[2]),resultPtr=name==='fd_pread'?args[4]:args[3];
        if(size===null||!ptr4(resultPtr)||(name==='fd_pread'&&!offset(args[3]))||!reserve(size))return deny();
        if(name==='fd_write'){
          if(args[0]===5&&traceEnabled){if(traceBytes()+size>TRACE_BYTES_LIMIT){onTraceTruncated();return wasi.ERRNO_NOSPC}}
          else {if(args[0]!==1&&args[0]!==2)return deny();if(outputBytes()+size>LIMITS.outputBytes){onTruncated();return wasi.ERRNO_NOSPC}}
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
  if(Object.keys(entries).length!==ARTIFACT.entries||Object.values(entries).reduce((n,a)=>n+a.length,0)!==LIMITS.unpackedBytes||entries['python.wasm']?.length!==ARTIFACT.wasmBytes)throw Error('Unexpected archive contents');
  const module=await WebAssembly.compile(verifyDefinedMemory(entries['python.wasm']));
  const names=knownImports(module),lib=makeLib(entries);
  const stdout=[],stderr=[],traceChunks=[];let outputBytes=0,truncated=false,traceBytes=0,traceTruncated=false;
  const capture=target=>data=>{if(outputBytes+data.length>LIMITS.outputBytes){truncated=true;throw Error('Output quota exceeded')};outputBytes+=data.length;target.push(data.slice())};
  const valuesMode=input.trace===LESSON_VALUES_MODE;
  const host=new WASI(['python','-B','-S','-c',valuesMode?lessonValuesWrapper:wrapper,String(input.n),input.trace?'1':'0'],['PYTHONHOME=/','PYTHONPATH=/lib'],[
    new OpenFile(new File(enc.encode(input.fixture),{readonly:true})),new ConsoleStdout(capture(stdout)),new ConsoleStdout(capture(stderr)),
    new PreopenDirectory('/lib',lib),new PreopenDirectory('/lesson',new Map([
      ['source.py',new File(enc.encode(input.source),{readonly:true})],['input.txt',new File(enc.encode(input.fixture),{readonly:true})]
    ])),new ConsoleStdout(data=>{if(traceBytes+data.length>TRACE_BYTES_LIMIT){traceTruncated=true;throw Error('Trace quota exceeded')}traceBytes+=data.length;traceChunks.push(data.slice())})],{debug:false});
  const {imports,state}=createImportPolicy(host,names,{outputBytes:()=>outputBytes,onTruncated:()=>{truncated=true},traceBytes:()=>traceBytes,traceEnabled:input.trace===true||valuesMode,onTraceTruncated:()=>{traceTruncated=true}});
  let inst,exit=null,error='',maxBlocked=false;
  const compiledMs=performance.now()-begin;onCompiled();
  const start=performance.now();
  try{
    inst=await WebAssembly.instantiate(module,{wasi_snapshot_preview1:imports});
    exit=host.start(inst);
  }catch(e){error='Guest execution failed'}
  let finalPages=0;
  if(inst){
    finalPages=inst.exports.memory.buffer.byteLength/65536;
    // Engine check, no allocation: ask for one page beyond the declared cap.
    try{inst.exports.memory.grow(LIMITS.maxPages-finalPages+1)}catch{maxBlocked=true}
  }
  let trace=[],lessonValues;
  if(valuesMode){
    if(exit!==0||error||traceTruncated)throw Error('Lesson value capture failed');
    const parsed=parseLessonValuesTrace(concat(traceChunks),input.n);
    lessonValues=parsed.events;
    trace=lessonValues.map(event=>event[0]);
    traceTruncated=parsed.truncated;
  }else if(input.trace){try{const [lines,flag,...extra]=dec.decode(concat(traceChunks)).split('\n');const parsed=JSON.parse(lines);if(extra.length||!['0','1'].includes(flag)||!Array.isArray(parsed)||parsed.length>64||parsed.some(x=>!Number.isSafeInteger(x)||x<1||x>8193))throw Error('Invalid trace');trace=parsed;traceTruncated ||= flag==='1'}catch{traceTruncated=true}}
  return {trace,traceTruncated,...(valuesMode?{lessonValues}:{}),exit,error,...boundedOutput(stdout,stderr,truncated),...state,compiledMs,runMs:performance.now()-start,finalPages,maxBlocked,imports:names.length};
}
