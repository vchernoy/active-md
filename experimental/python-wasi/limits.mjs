import {sha256} from '@noble/hashes/sha2.js';
import artifact from './artifact.json' with {type:'json'};
import {LESSON_SOURCE,LESSON_VALUES_MODE,LESSON_VALUES_LIMIT,validLessonValues} from './lesson-values.mjs';
export const ARTIFACT=Object.freeze(artifact);
export const ARCHIVE_SHA=ARTIFACT.sha256;
export const LIMITS=Object.freeze({archiveBytes:ARTIFACT.archiveBytes,unpackedBytes:ARTIFACT.unpackedBytes,sourceBytes:8192,fixtureBytes:2048,outputBytes:4096,maxPages:1024,maxCalls:50000,maxFds:512,ioBytes:1048576,runMs:3000,absoluteMs:16000,startupMs:12000});
const enc=new TextEncoder();
export function bounded(s,limit){return typeof s==='string'&&s.length<=limit&&enc.encode(s).length<=limit}
// Validate and copy only own enumerable data properties. Never read the caller's
// getters or use its object again after validation. Reflect.ownKeys includes
// non-enumerable keys and symbols; exotic objects/traps fail closed on errors.
export function snapshotInput(x){
 try{
  if(!x||typeof x!=='object'||Array.isArray(x))return null;
  const proto=Object.getPrototypeOf(x);
  if(proto!==Object.prototype&&proto!==null)return null;
  const keys=Reflect.ownKeys(x),required=['source','fixture','n'];
  const hasTrace=keys.includes('trace');
  if(hasTrace)required.push('trace');
  else if(proto&&Object.hasOwn(proto,'trace'))return null;
  if(keys.length!==required.length||!required.every(k=>keys.includes(k)))return null;
  const fixed={source:undefined,fixture:undefined,n:undefined,trace:false};
  for(const k of required){
   const d=Object.getOwnPropertyDescriptor(x,k);
   if(!d?.enumerable||!Object.hasOwn(d,'value'))return null;
   fixed[k]=d.value;
  }
  const {source,fixture,n,trace}=fixed;
  if(!bounded(source,LIMITS.sourceBytes)||!bounded(fixture,LIMITS.fixtureBytes)||!Number.isSafeInteger(n)||n<0||n>100)return null;
  if(typeof trace!=='boolean'&&!(trace===LESSON_VALUES_MODE&&source===LESSON_SOURCE&&fixture===''))return null;
  return fixed;
 }catch{return null}
}
export function validInput(x){return snapshotInput(x)!==null}
export async function sha(buffer){return Array.from(sha256(new Uint8Array(buffer)),n=>n.toString(16).padStart(2,'0')).join('')}
// The same validator is bundled into the trusted Worker/frame/parent code.
export function validGuestResult(r,input){
  if(input!==undefined){input=snapshotInput(input);if(!input)return false}
  const values=input?.trace===LESSON_VALUES_MODE;
  const keys=['exit','error','output','stderr','truncated','hostCalls','denials','compiledMs','runMs','finalPages','maxBlocked','imports','trace','traceTruncated'];
  if(values)keys.push('lessonValues');
  if(!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))return false;
  if(r.exit!==null&&(!Number.isSafeInteger(r.exit)||r.exit<0||r.exit>255))return false;
  if(typeof r.error!=='string'||r.error.length>512||typeof r.output!=='string'||typeof r.stderr!=='string'||
    r.output.length+r.stderr.length>4096||new TextEncoder().encode(r.output+r.stderr).length>4096)return false;
  if(typeof r.truncated!=='boolean'||typeof r.maxBlocked!=='boolean'||r.imports!==42||
    !Number.isSafeInteger(r.hostCalls)||r.hostCalls<0||r.hostCalls>50001||!Number.isSafeInteger(r.denials)||r.denials<0||r.denials>r.hostCalls||
    !Number.isSafeInteger(r.finalPages)||r.finalPages<0||r.finalPages>1024||
    !Number.isFinite(r.compiledMs)||r.compiledMs<0||!Number.isFinite(r.runMs)||r.runMs<0)return false;
  if(typeof r.traceTruncated!=='boolean'||!Array.isArray(r.trace)||r.trace.length>64||
    !Array.from(r.trace).every(x=>Number.isSafeInteger(x)&&x>=1&&x<=8193))return false;
  if(values)return r.exit===0&&!r.error&&Object.keys(r.trace).length===r.trace.length&&validLessonValues(r.lessonValues,input.n)&&r.lessonValues.length>0&&
    (!r.traceTruncated||r.lessonValues.length===LESSON_VALUES_LIMIT)&&r.lessonValues.length===r.trace.length&&
    r.lessonValues.every((event,i)=>event[0]===r.trace[i]);
  return !input||!!input.trace||(!r.trace.length&&!r.traceTruncated);
}
