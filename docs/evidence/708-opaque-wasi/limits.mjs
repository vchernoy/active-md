import {sha256} from '@noble/hashes/sha2.js';
import artifact from './artifact.json' with {type:'json'};
export const ARTIFACT=Object.freeze(artifact);
export const ARCHIVE_SHA=ARTIFACT.sha256;
export const LIMITS=Object.freeze({archiveBytes:ARTIFACT.archiveBytes,unpackedBytes:ARTIFACT.unpackedBytes,sourceBytes:8192,fixtureBytes:2048,outputBytes:4096,maxPages:1024,maxCalls:50000,maxFds:512,ioBytes:1048576,runMs:3000,absoluteMs:16000,startupMs:12000});
const enc=new TextEncoder();
export function bounded(s,limit){return typeof s==='string'&&s.length<=limit&&enc.encode(s).length<=limit}
export function validInput(x){return x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===3&&['source','fixture','n'].every(k=>Object.hasOwn(x,k))&&bounded(x.source,LIMITS.sourceBytes)&&bounded(x.fixture,LIMITS.fixtureBytes)&&Number.isSafeInteger(x.n)&&x.n>=0&&x.n<=100}
export async function sha(buffer){return Array.from(sha256(new Uint8Array(buffer)),n=>n.toString(16).padStart(2,'0')).join('')}
// Self-contained function also injected into the trusted hashed frame bootstrap.
export function validGuestResult(r){
  const keys=['exit','error','output','stderr','truncated','hostCalls','denials','compiledMs','runMs','finalPages','maxBlocked','imports','diagnostics'];
  if(!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))return false;
  if(r.exit!==null&&(!Number.isSafeInteger(r.exit)||r.exit<0||r.exit>255))return false;
  if(typeof r.error!=='string'||r.error.length>512||typeof r.output!=='string'||typeof r.stderr!=='string'||
    r.output.length+r.stderr.length>4096||new TextEncoder().encode(r.output+r.stderr).length>4096)return false;
  if(typeof r.truncated!=='boolean'||typeof r.maxBlocked!=='boolean'||r.imports!==42||
    !Number.isSafeInteger(r.hostCalls)||r.hostCalls<0||r.hostCalls>50001||!Number.isSafeInteger(r.denials)||r.denials<0||r.denials>r.hostCalls||
    !Number.isSafeInteger(r.finalPages)||r.finalPages<0||r.finalPages>1024||
    !Number.isFinite(r.compiledMs)||r.compiledMs<0||!Number.isFinite(r.runMs)||r.runMs<0)return false;
  return r.diagnostics===null||(r.diagnostics!==null&&typeof r.diagnostics==='object'&&!Array.isArray(r.diagnostics)&&Object.keys(r.diagnostics).length===4&&['opaque','storageBlocked','fetchBlocked','scriptBlocked'].every(k=>Object.hasOwn(r.diagnostics,k)&&typeof r.diagnostics[k]==='boolean'));
}
