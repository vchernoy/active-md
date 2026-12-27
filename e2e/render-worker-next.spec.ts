import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const next = createRequire(import.meta.url).resolve('next/dist/bin/next');

// Build public package exports, not Playground source aliases. No resolver, loader or worker-condition settings.
for (const mode of ['turbopack', 'webpack'] as const) {
  test(`the render Worker works in a production Next ${mode} consumer`, async ({ page, context }) => {
    test.setTimeout(180_000); // Includes a cold framework build, separately bounded below.
    const root = await mkdtemp(join(fileURLToPath(new URL('..', import.meta.url)), '.consumer-next-'));
    const output = join(root, 'out');
    const server = createServer(async (request, response) => {
      try {
        const path = decodeURIComponent(new URL(request.url!, 'http://local').pathname);
        const file = resolve(output, '.' + (path === '/' ? '/index.html' : path));
        if (!file.startsWith(output + sep)) { response.writeHead(404); response.end(); return; }
        const content = await readFile(file);
        const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain', '.json': 'application/json' };
        response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
        response.setHeader('Content-Security-Policy', "worker-src 'self'");
        response.end(content);
      } catch { response.writeHead(404); response.end(); }
    });
    try {
      await mkdir(join(root, 'app'));
      await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'render-worker-next-consumer', private: true, type: 'module' }));
      // Export mode and a CPU budget keep the fixture small; neither changes module/Worker resolution.
      await writeFile(join(root, 'next.config.mjs'), "export default { output: 'export', experimental: { cpus: 1 } };\n");
      await writeFile(join(root, 'app/layout.jsx'), 'export default function Layout({children}) { return <html lang="en"><body>{children}</body></html>; }\n');
      await writeFile(join(root, 'app/render-worker.js'), "import { serveRender } from '@vchernoy/active-runtime/render/worker';\nserveRender(self);\n");
      await writeFile(join(root, 'app/page.jsx'), `
        'use client';
        import { useEffect, useState } from 'react';
        import { createRenderClient } from '@vchernoy/active-runtime/render';
        export default function Page() {
          const [result, setResult] = useState('waiting');
          useEffect(() => {
            let active = true;
            const client = createRenderClient({ createWorker: () => new Worker(new URL('./render-worker.js', import.meta.url), { type: 'module' }) });
            void client.render('# Hello &copy;').then(value => { if (active) setResult(value.kind === 'ok' ? value.payload.html : value.kind); });
            return () => { active = false; client.close(); };
          }, []);
          return <output>{result}</output>;
        }
      `);
      await run(process.execPath, [next, 'build', ...(mode === 'webpack' ? ['--webpack'] : [])], {
        cwd: root,
        env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '1' },
        timeout: 150_000,
        maxBuffer: 2 * 1024 * 1024,
      });
      await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
      const origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
      const workers: string[] = [], unexpected: string[] = [], errors: string[] = [];
      page.on('worker', worker => workers.push(worker.url()));
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) { unexpected.push(url.origin + url.pathname); return route.abort(); }
        return route.continue();
      });
      await page.goto(origin + '/');
      await expect(page.locator('output')).toContainText('Hello ©</h1>', { timeout: 15_000 });
      expect(workers).toHaveLength(1);
      expect(new URL(workers[0]!).origin).toBe(origin);
      expect(new URL(workers[0]!).protocol).toBe('http:');
      expect(unexpected).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      server.closeAllConnections();
      await new Promise<void>(done => server.close(() => done()));
      await rm(root, { recursive: true, force: true });
    }
  });
}
