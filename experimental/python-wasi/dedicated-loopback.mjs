import artifact from './artifact.json' with {type:'json'};

// Disposable research only. Distinct loopback *sites*, not merely different
// ports/origins on the same hostname. No public hostname, HTTPS deployment,
// arbitrary path or Markdown-controlled configuration can enable this mode.
export const DEDICATED_PATH='/immutable/python-wasi/'+artifact.sha256+'/';
export function isDedicatedLoopback(origin,base){
 const host=new URL(origin),asset=new URL(base,host);
 return typeof base==='string'&&base===asset.origin+DEDICATED_PATH&&host.origin===origin&&host.protocol==='http:'&&host.hostname==='localhost'&&Number(host.port)>0&&
  asset.protocol==='http:'&&asset.hostname==='127.0.0.1'&&Number(asset.port)>0&&asset.port!==host.port&&
  asset.pathname===DEDICATED_PATH&&!asset.username&&!asset.password&&!asset.search&&!asset.hash;
}
