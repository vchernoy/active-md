import assert from 'node:assert/strict';
import {dedicatedRequest} from './dedicated-server.mjs';
import {DEDICATED_PATH} from './dedicated-loopback.mjs';

const config={assetHost:'127.0.0.1:4321',parentOrigin:'http://localhost:1234'};
const cors={host:config.assetHost,origin:config.parentOrigin,'sec-fetch-site':'cross-site','sec-fetch-mode':'cors','sec-fetch-dest':'empty'};
const nav={host:config.assetHost,'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate','sec-fetch-dest':'iframe'};
const req=(filename,headers=cors,method='GET')=>({method,url:DEDICATED_PATH+filename,headers});
for(const filename of ['python.zip','worker.js','frame.html'])assert.deepEqual(dedicatedRequest(req(filename),config),{filename,cors:true});
assert.deepEqual(dedicatedRequest(req('frame.html',nav),config),{filename:'frame.html',cors:false});
for(const filename of ['frame.html?','frame.html?x=1','./frame.html','%66rame.html','worker.js/','../python.zip','other'])assert.equal(dedicatedRequest(req(filename),config),null);
for(const h of [{host:'localhost:4321'},{origin:'http://localhost:9999'},{origin:'null'},{cookie:'synthetic=present'},
 {authorization:'Bearer synthetic'},{'proxy-authorization':'Basic synthetic'},{referer:'http://localhost:1234/'},{'sec-fetch-site':'same-site'},{'sec-fetch-mode':'no-cors'},{'sec-fetch-dest':'script'}])assert.equal(dedicatedRequest(req('frame.html',{...cors,...h}),config),null);
for(const method of ['HEAD','POST','OPTIONS'])assert.equal(dedicatedRequest(req('frame.html',cors,method),config),null);
assert.equal(dedicatedRequest(req('worker.js',nav),config),null);
assert.equal(dedicatedRequest(req('frame.html',{...nav,origin:config.parentOrigin}),config),null);
console.log('Dedicated fixture request policy: exact routes, CORS and frame navigation, credentials, origin, method and path rejection PASS');
