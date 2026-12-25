import {createHash} from 'node:crypto';
import {LIMITS,ARCHIVE_SHA} from './limits.mjs';
import {isDedicatedLoopback} from './dedicated-loopback.mjs';
const hash=(bytes,encoding='hex')=>createHash('sha256').update(bytes).digest(encoding);
// Trusted host build/startup only: make exact immutable route bodies and response headers.
// The caller MUST serve them unchanged, without redirects, middleware or user content.
export function preparePythonAssets({archive,worker,frame,origin,assetBase,enabled=false,dedicatedLoopback=false}){
 const host=new URL(origin);
 if(host.origin!==origin||host.username||host.password||host.search||host.hash||
 !(host.protocol==='https:'||(host.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(host.hostname))))throw Error('Invalid origin');
 if(archive.byteLength!==LIMITS.archiveBytes||hash(archive)!==ARCHIVE_SHA||worker.byteLength>200000||frame.byteLength>90000)throw Error('Invalid artifact');
 const assetURL=new URL(assetBase,origin);if((dedicatedLoopback===true?!isDedicatedLoopback(origin,assetBase):assetURL.origin!==origin)||assetURL.search||assetURL.hash||assetURL.username||assetURL.password||!assetURL.pathname.endsWith('/'))throw Error('Invalid asset base');
 const workerSHA=hash(worker);
 const script='const HOST='+JSON.stringify(origin)+',WORKER_SHA='+JSON.stringify(workerSHA)+';\n'+new TextDecoder('utf-8',{fatal:true}).decode(frame);
 if(/<\/script/i.test(script))throw Error('Unsafe trusted frame bundle');
 const body='<!doctype html><meta charset="utf-8"><script>'+script+'</script>';
 const frameSHA=hash(body);
 const base="default-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; ";
 const frameCSP=base+"sandbox allow-scripts; script-src 'sha256-"+hash(script,'base64')+"' 'wasm-unsafe-eval'; connect-src 'none'; worker-src blob:; frame-src 'none'; frame-ancestors "+origin;
 return {config:{enabled:enabled===true,assetBase:assetURL.href,workerSHA,frameSHA,...(dedicatedLoopback===true?{dedicatedLoopback:true}:{})},body,frameCSP};
}
