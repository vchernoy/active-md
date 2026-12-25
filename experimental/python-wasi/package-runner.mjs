import {createPythonRunner as createInternalRunner} from './host.mjs';
import {isDedicatedLoopback} from './dedicated-loopback.mjs';
// The packed candidate is intentionally loopback-only. The raw source runner
// is an internal research implementation, not an exported production bypass.
export function createPythonRunner(config={}){
 if(config?.enabled!==true)return createInternalRunner();
 const location=globalThis.location;
 if(!location)throw Error('Packaged Python runtime requires a loopback browser host');
 const host=new URL(location.origin),asset=new URL(config.assetBase,location.href);
 if(host.origin!==location.origin||!['http:','https:'].includes(host.protocol)||!['127.0.0.1','localhost','[::1]'].includes(host.hostname)||(config.dedicatedLoopback===true?!isDedicatedLoopback(location.origin,config.assetBase):asset.origin!==host.origin))
   throw Error('Packaged Python runtime remains loopback-only');
 return createInternalRunner(config);
}
