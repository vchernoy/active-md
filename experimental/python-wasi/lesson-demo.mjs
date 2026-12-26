// Explicit local-only test fixture. Does not publish, register or deploy.
import {serveDedicated} from './dedicated-server.mjs';

const server = await serveDedicated({archivePath:process.env.PYTHON_ARCHIVE,lesson:true});
console.log('Open the local research lesson:',server.parentOrigin);
console.log('Dedicated noncredentialed asset site:',server.assetOrigin);
async function stop() {
  await server.close();
}
process.once('SIGINT',stop);
process.once('SIGTERM',stop);
