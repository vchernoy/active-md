import {build} from 'esbuild';
await build({entryPoints:['worker.mjs'],outfile:'dist/worker-bundle.js',bundle:true,platform:'browser',format:'iife',target:'es2022',minify:true,legalComments:'eof'});
await build({entryPoints:['frame.js'],outfile:'dist/frame-bundle.js',bundle:true,platform:'browser',format:'iife',target:'es2022',minify:true,legalComments:'eof'});
await build({entryPoints:['demo.mjs'],outfile:'dist/host-bundle.js',bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,legalComments:'eof',external:['/config.mjs']});
