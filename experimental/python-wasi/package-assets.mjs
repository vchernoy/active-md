import {readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {preparePythonAssets} from './assets.mjs';
import {ARTIFACT,LIMITS} from './limits.mjs';
import {isDedicatedLoopback} from './dedicated-loopback.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const directory=new URL('./',import.meta.url);
function exactFile(url,entry,max){
 if(!entry||!Number.isSafeInteger(entry.bytes)||entry.bytes<=0||entry.bytes>max||!/^[a-f0-9]{64}$/.test(entry.sha256))throw Error('Invalid package manifest');
 if(statSync(url).size!==entry.bytes)throw Error('Asset size mismatch');
 const data=readFileSync(url);
 if(data.length!==entry.bytes||hash(data)!==entry.sha256)throw Error('Asset digest mismatch');
 return data;
}
// No disk reads or runtime assets when disabled. Manifest and bundles are trusted package files.
// The binary is deliberately NOT part of npm distribution; approved host supplies local file.
export function loadPythonAssets({enabled=false,origin,assetBase,archivePath,dedicatedLoopback=false}={}){
 if(enabled!==true)return null;
 // Until the dedicated cookieless-origin/browser integration is validated, the
 // packaged loader may be used only in a disposable loopback fixture.
 const host=new URL(origin),base=new URL(assetBase,origin);
 if(host.origin!==origin||!['http:','https:'].includes(host.protocol)||!['127.0.0.1','localhost','[::1]'].includes(host.hostname)||(dedicatedLoopback===true?!isDedicatedLoopback(origin,assetBase):base.origin!==host.origin))throw Error('Packaged Python runtime remains loopback-only');
 const manifestFile=new URL('asset-manifest.json',directory);
 if(statSync(manifestFile).size>20000)throw Error('Manifest too large');
 const manifest=JSON.parse(readFileSync(manifestFile,'utf8'));
 if(JSON.stringify(manifest.archive)!==JSON.stringify(ARTIFACT))throw Error('Artifact manifest mismatch');
 const worker=exactFile(new URL('worker-bundle.js',directory),manifest.files['worker-bundle.js'],200000);
 const frame=exactFile(new URL('frame-bundle.js',directory),manifest.files['frame-bundle.js'],90000);
 const archive=exactFile(archivePath,{bytes:LIMITS.archiveBytes,sha256:ARTIFACT.sha256},LIMITS.archiveBytes);
 const result=preparePythonAssets({archive,worker,frame,origin,assetBase,enabled:true,dedicatedLoopback});
 return {...result,worker,archive,manifest};
}
