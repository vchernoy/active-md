import { expect, test } from '@playwright/test';
import { build } from 'vite';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A consumer of the published exports (built dist, not source aliases) with the bundler's default
// settings. The Playground sets the `worker` condition itself, so its tests cannot see a regression.
test('the published render Worker works with default bundler settings', async ({ page }) => {
  const root = await mkdtemp(join(fileURLToPath(new URL('..', import.meta.url)), '.consumer-'));
  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, 'http://x').pathname;
    try {
      const content = await readFile(join(root, 'dist', path === '/' ? 'index.html' : path));
      response.setHeader('Content-Security-Policy', "worker-src 'self'");
      response.setHeader('Content-Type', extname(path) === '.js' ? 'text/javascript' : 'text/html');
      response.end(content);
    } catch { response.writeHead(404); response.end(); }
  });
  try {
    await writeFile(join(root, 'index.html'), '<!doctype html><output></output><script type="module" src="./main.js"></script>');
    await writeFile(join(root, 'worker.js'), "import { serveRender } from '@vchernoy/active-runtime/render/worker';\nserveRender(self);\n");
    await writeFile(join(root, 'main.js'), `
      import { createRenderClient } from '@vchernoy/active-runtime/render';
      const client = createRenderClient({ createWorker: () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }) });
      const result = await client.render('# Hello &copy;');
      document.querySelector('output').textContent = result.kind === 'ok' ? result.payload.html : result.kind;
    `);
    await build({ root, configFile: false, logLevel: 'error' });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    await page.goto('http://127.0.0.1:' + (server.address() as { port: number }).port + '/');
    await expect(page.locator('output')).toContainText('Hello ©</h1>', { timeout: 15000 });
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});
