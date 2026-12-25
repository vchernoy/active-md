import {build} from 'esbuild';
await build({entryPoints:['worker.mjs'],outfile:'dist/worker-bundle.js',bundle:true,platform:'browser',format:'iife',target:'es2022',minify:true,legalComments:'eof'});
await build({entryPoints:['frame.js'],outfile:'dist/frame-bundle.js',bundle:true,platform:'browser',format:'iife',target:'es2022',minify:true,legalComments:'eof'});
await build({entryPoints:['demo.mjs'],outfile:'dist/host-bundle.js',bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,legalComments:'eof',external:['/config.mjs']});

import fs from 'node:fs';
import {createHash} from 'node:crypto';
import artifact from './artifact.json' with {type:'json'};
await build({entryPoints:['package-runner.mjs'],outfile:'dist/runner.mjs',bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,legalComments:'eof'});
await build({entryPoints:['package-assets.mjs'],outfile:'dist/assets.mjs',bundle:true,platform:'node',format:'esm',target:'node22',minify:true,legalComments:'eof'});
const files=Object.fromEntries(['worker-bundle.js','frame-bundle.js','runner.mjs','assets.mjs'].map(name=>{
 const data=fs.readFileSync('dist/'+name);return [name,{bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}];
}));
const metadata=JSON.parse(fs.readFileSync('package.json','utf8'));
fs.writeFileSync('dist/asset-manifest.json',JSON.stringify({version:metadata.version,archive:artifact,files},null,2)+'\n');
const notices=[
 ['@bjorn3/browser_wasi_shim','LICENSE-MIT'],['@bjorn3/browser_wasi_shim','LICENSE-APACHE'],
 ['fflate','LICENSE'],['@noble/hashes','LICENSE']
].map(([name,file])=>name+' '+file+'\n'+fs.readFileSync('node_modules/'+name+'/'+file,'utf8'));
fs.writeFileSync('dist/THIRD-PARTY-NOTICES.txt',notices.join('\n\n'));
