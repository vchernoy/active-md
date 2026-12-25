// Offline review evidence for the bundled browser shim/helpers, not served assets.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const destination=process.argv[2];assert.ok(destination,'Pass a scratch notice directory');
const lock=JSON.parse(fs.readFileSync('package-lock.json','utf8'));
const components={
  '@bjorn3/browser_wasi_shim':['LICENSE-MIT','LICENSE-APACHE'],
  'fflate':['LICENSE'],
  '@noble/hashes':['LICENSE'],
};
fs.mkdirSync(destination,{recursive:true});
const output={};
for(const [name,files] of Object.entries(components)){
  const base=path.join('node_modules',name), metadata=JSON.parse(fs.readFileSync(path.join(base,'package.json'),'utf8'));
  const locked=lock.packages['node_modules/'+name];assert.equal(metadata.version,locked.version);assert.ok(locked.integrity);
  const entry={version:metadata.version,license:metadata.license,integrity:locked.integrity,notices:{}};
  for(const file of files){const data=fs.readFileSync(path.join(base,file)),target=name.replace(/[^a-z0-9_-]/gi,'_')+'-'+file;fs.writeFileSync(path.join(destination,target),data);entry.notices[target]=createHash('sha256').update(data).digest('hex')}
  output[name]=entry;
}
fs.writeFileSync(path.join(destination,'host-manifest.json'),JSON.stringify(output,null,2)+'\n');
console.log('Verified installed versions against lock; copied four runtime helper notices. Build/test-only tooling omitted.');
