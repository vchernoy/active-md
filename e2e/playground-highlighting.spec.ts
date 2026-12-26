import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

let server: Server;
let directory: string;
let url: string;
// Use the production chunks. Vite's first-time dev optimizer can add server
// compilation time to the worker's intentional 350 ms startup deadline.
test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'active-md-highlight-'));
  await build({ root: new URL('../apps/playground', import.meta.url).pathname, base: '/', logLevel: 'error',
    build: { outDir: directory, emptyOutDir: true } });
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
    '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };
  server = createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url!, 'http://127.0.0.1').pathname;
      const file = resolve(directory, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(directory + sep)) throw new Error('invalid asset');
      const content = await readFile(file);
      response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
      response.setHeader('Cache-Control', 'no-store');
      response.end(content);
    } catch { response.writeHead(404); response.end(); }
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  url = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/';
});
test.afterAll(async () => {
  await new Promise<void>(done => server ? server.close(() => done()) : done());
  if (directory) await rm(directory, { recursive: true, force: true });
});
const fence = (code: string, language = 'python') => '```' + language + '\n' + code + '\n```';
const payload = 'def greet(name: str) -> str:\n    # <script>alert(1)</script> {{x}} 😀\n    return f"Hello {name}"';
const marker = '#doc pre > code[data-active-highlight="python"]';
const colors = marker + ' span[class^="active-code-"]';
const code = '#doc pre > code';

async function author(page: Page) {
  await page.goto(url + '?playground=edit');
  await expect(page.locator('#source')).not.toHaveValue('');
  await expect(page.locator('#highlight-code')).toBeEnabled();
  await expect(page.locator('#highlight-code')).not.toBeChecked();
}
async function view(page: Page, markdown: string) {
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(markdown);
  await page.locator('#mode-view').click();
  await expect(page.locator('#share-ai')).toBeEnabled();
}
async function observeWorkers(page: Page, stallFirst = false, scrollOnFirstStall = false) {
  await page.addInitScript(({ stall, scroll }) => {
    const Original = Worker;
    const trace = { created: [] as string[], terminated: 0, sent: 0 };
    const readiness = { sent: 0, received: 0, prematureSource: 0, elapsedMs: [] as number[] };
    const scrollTrace = { stalledSource: '', destination: '' };
    Object.assign(window, { highlightTrace: trace, highlightReadiness: readiness, highlightScroll: scrollTrace });
    window.Worker = class Observed extends Original {
      private readonly stall: boolean;
      private readonly highlighting: boolean;
      private waiting: number | undefined;
      constructor(path: string | URL, options?: WorkerOptions) {
        super(path, options);
        this.highlighting = String(path).includes('python-highlight-worker');
        if (this.highlighting) trace.created.push(String(path));
        this.stall = this.highlighting && stall && trace.created.length === 1;
        if (!this.highlighting) return;
        this.addEventListener('message', event => {
          if (event.data?.id === 0 && event.data?.ready === true && this.waiting !== undefined) {
            readiness.received++; readiness.elapsedMs.push(performance.now() - this.waiting); this.waiting = undefined;
          }
        });
      }
      override postMessage(message: unknown, transfer?: Transferable[] | StructuredSerializeOptions) {
        if (!this.highlighting) {
          if (transfer === undefined) super.postMessage(message);
          else super.postMessage(message, transfer as Transferable[]);
          return;
        }
        const control = message as { id?: unknown; ready?: unknown } | null;
        if (control?.id === 0 && control.ready === true) {
          readiness.sent++; this.waiting = performance.now();
          super.postMessage(message); // a stalled test stalls only the source, not initialization
          return;
        }
        if (this.waiting !== undefined) readiness.prematureSource++;
        trace.sent++;
        // The first request is intentionally never delivered; exercise real
        // browser lifecycle and client fallback without running synthetic code.
        if (!this.stall) {
          if (transfer === undefined) super.postMessage(message);
          else super.postMessage(message, transfer as Transferable[]);
        } else if (scroll && trace.sent === 1) {
          // Scroll in the browser task that actually starts the withheld source request,
          // not after a test-driver round trip (which can outlast the real 350 ms deadline).
          // The normal IntersectionObserver still observes the actual scroll and cancels it.
          const candidates = document.querySelectorAll('#doc pre > code[data-active-highlight="python"]');
          const last = candidates[candidates.length - 1]!;
          scrollTrace.stalledSource = (message as { source: string }).source;
          scrollTrace.destination = last.textContent!;
          last.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
      }
      override terminate() { if (this.highlighting) trace.terminated++; super.terminate(); }
    };
  }, { stall: stallFirst, scroll: scrollOnFirstStall });
}
const trace = (page: Page) => page.evaluate(() => (window as unknown as {
  highlightTrace: { created: string[]; terminated: number; sent: number };
}).highlightTrace);
const readiness = (page: Page) => page.evaluate(() => (window as unknown as {
  highlightReadiness: { sent: number; received: number; prematureSource: number; elapsedMs: number[] };
}).highlightReadiness);

test('author opt-in loads no highlighter for plain/unsupported fences, one fixed worker for Python/py; text/copy/colors survive', async ({ page, browserName, context }) => {
  const assets: string[] = [];
  const thirdParty: string[] = [];
  page.on('request', r => {
    const address = r.url();
    if (!address.startsWith(url)) thirdParty.push(address);
    // Exclude the tiny renderer marker/limit module, which is not a highlighter.
    if (/\/assets\/(?:highlight-|python-highlight-worker-)/.test(address)) assets.push(address);
  });
  await observeWorkers(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 844 });
  await author(page);
  await page.locator('#highlight-code').check();
  const plainInputs = [fence(payload, 'python active'), fence(payload, 'JavaScript'),
    fence('x'.repeat(193)), fence(payload, ''), fence(payload, 'Python'),
    fence(payload, 'python https://example.invalid/grammar.js')].join('\n\n');
  await view(page, plainInputs);
  await expect(page.locator(code)).toHaveCount(6);
  expect(await trace(page)).toEqual({ created: [], terminated: 0, sent: 0 });
  expect(assets).toEqual([]);

  // Compare the same rendered code before and after opt-in, without touching Calc or author source.
  const input = fence(payload) + '\n\n' + fence('print("hello")', 'py') + '\n\n' +
    fence(payload, 'python active') + '\n\n' + fence('input n = 2 in 0..10', 'calc') + '\n\n:edit{input=n} :value[n*2]';
  await page.locator('#highlight-code').uncheck();
  await view(page, input);
  const originals = await page.locator(code).allTextContents();
  expect(await page.locator(colors).count()).toBe(0);
  const selectedText = () => page.evaluate(selector => {
    const range = document.createRange(); range.selectNodeContents(document.querySelector(selector)!);
    const selection = getSelection()!;
    selection.removeAllRanges(); selection.addRange(range);
    const text = selection.toString();
    selection.removeAllRanges();
    return text;
  }, code);
  const plainSelection = await selectedText();
  const copyCode = async () => {
    await page.evaluate(selector => {
      const range = document.createRange(); range.selectNodeContents(document.querySelector(selector)!);
      getSelection()!.removeAllRanges(); getSelection()!.addRange(range);
    }, code);
    await page.keyboard.press('Control+c');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    await page.evaluate(() => getSelection()?.removeAllRanges());
    return copied;
  };
  let plainClipboard: string | undefined;
  if (browserName === 'chromium') {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    plainClipboard = await copyCode();
    expect(plainClipboard.trimEnd()).toBe(plainSelection.trimEnd());
  }
  await page.locator('#highlight-code').check();
  await expect(page.locator(marker)).toHaveCount(2);
  await expect(page.locator(marker + ' .active-code-keyword').first()).toBeVisible();
  await expect.poll(async () => (await trace(page)).terminated).toBe(1);
  const recorded = await trace(page);
  expect(recorded.created).toHaveLength(1);
  expect(recorded.created[0]).toContain('python-highlight-worker');
  expect(recorded.sent).toBe(2);
  expect(assets.some(address => /\/assets\/highlight-.*\.js$/.test(address))).toBe(true);
  expect(assets.some(address => /\/assets\/highlight-.*\.css$/.test(address))).toBe(true);
  expect(await page.locator(code).allTextContents()).toEqual(originals);
  expect(await selectedText()).toBe(plainSelection);
  expect(await page.locator('#doc pre:nth-of-type(3) code span').count()).toBe(0);
  expect(await page.locator('#doc script').count()).toBe(0);
  await expect(page.locator(marker + ' .active-code-keyword').first()).toHaveCSS('color', 'rgb(153, 65, 26)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator(marker + ' .active-code-keyword').first()).toHaveCSS('color', 'rgb(255, 169, 122)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Fixed paper/board styles keep their own palette, independent of the host color scheme.
  await page.locator('#doc-style').selectOption('notebook');
  await expect(page.locator(marker + ' .active-code-keyword').first()).toHaveCSS('color', 'rgb(153, 65, 26)');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('#doc-style').selectOption('chalkboard');
  await expect(page.locator(marker + ' .active-code-keyword').first()).toHaveCSS('color', 'rgb(255, 169, 122)');
  await page.locator('#doc-style').selectOption('plain');
  // Native clipboard bytes are the same before and after introducing adjacent spans.
  if (plainClipboard !== undefined) expect(await copyCode()).toBe(plainClipboard);
  const inputBox = page.locator('#doc input[data-active-input="n"]');
  await inputBox.fill('5');
  await expect(page.locator('#doc output[data-active-value="n*2"]')).toHaveText('10');
  expect(thirdParty).toEqual([]);

  // Serialize the actual already-colored DOM with the optional CSS: static offline content
  // does not depend on loading another Worker. This is not the TypeBridge interactive exporter.
  const html = await page.locator('#doc').innerHTML();
  const offline = await context.newPage();
  const offlineRequests: string[] = [];
  await offline.route('**/*', request => { offlineRequests.push(request.request().url()); return request.abort(); });
  await offline.setContent('<meta charset="utf-8"><style>' + readFileSync(new URL('../packages/runtime/highlight.css', import.meta.url), 'utf8') + '</style>' + html);
  expect(await offline.locator('pre code').allTextContents()).toEqual(originals);
  expect(await offline.locator('.active-code-keyword').count()).toBeGreaterThan(0);
  expect(offlineRequests).toEqual([]);
  await offline.close();
});

test('stale worker terminates on switching to Edit, and a new view colors only new source', async ({ page }) => {
  await observeWorkers(page, true);
  await author(page);
  await page.locator('#highlight-code').check();
  await view(page, fence(payload));
  await expect.poll(async () => (await trace(page)).sent).toBe(1);
  await page.locator('#mode-edit').click();
  await expect.poll(async () => (await trace(page)).terminated).toBe(1);
  await page.locator('#source').fill(fence('def fresh():\n    return 123'));
  await page.locator('#mode-view').click();
  await expect(page.locator('#share-ai')).toBeEnabled();
  await expect(page.locator('#doc .active-code-keyword').first()).toBeVisible();
  await expect(page.locator(code)).toHaveText('def fresh():\n    return 123');
  await expect.poll(async () => (await trace(page)).terminated).toBe(2);
  expect((await trace(page)).created).toHaveLength(2);
});

test('a browser worker that does not answer falls back, and the next revision remains usable', async ({ page }) => {
  await observeWorkers(page, true);
  await author(page);
  await page.locator('#highlight-code').check();
  await view(page, fence(payload) + '\n\n' + fence('print(9)'));
  await expect.poll(async () => (await trace(page)).terminated).toBe(1);
  expect((await trace(page)).sent).toBe(1);
  expect(await page.locator(colors).count()).toBe(0);
  await view(page, fence('def fresh():\n    return 1'));
  await expect(page.locator(colors).first()).toBeVisible();
});

test('shared links are always plain, including when their source explicitly requests Python', async ({ page }) => {
  await observeWorkers(page);
  const hash = deflateRawSync(Buffer.from(fence(payload))).toString('base64url');
  await page.goto(url + '?playground#doc=' + hash);
  await expect(page.locator('#doc code')).toHaveText(payload);
  await expect(page.locator('#highlight-code')).toBeDisabled();
  await expect(page.locator(marker)).toHaveCount(0);
  expect(await trace(page)).toEqual({ created: [], terminated: 0, sent: 0 });
});

test('browser CSP/worker-origin boundary and malformed message fallback keep code plain and literal', async ({ page }) => {
  await observeWorkers(page);
  const external: string[] = [];
  page.on('request', request => { if (!request.url().startsWith(url)) external.push(request.url()); });
  await author(page);
  // Serve a synthetic invalid response from the same trusted local asset route.
  // The real browser worker posts it through the same structured-clone boundary.
  await page.route(/\/assets\/python-highlight-worker-.*\.js(?:\?|$)/, route => route.fulfill({
    contentType: 'text/javascript',
    body: 'self.onmessage=e=>self.postMessage({id:e.data.id,segments:[["<img src=x onerror=alert(1)>",e.data.source]]});',
  }));
  await page.locator('#highlight-code').check();
  await view(page, fence(payload));
  await expect.poll(async () => (await trace(page)).terminated).toBe(1);
  await expect(page.locator(code)).toHaveText(payload);
  expect(await page.locator(colors).count()).toBe(0);
  expect(await page.locator('#doc img, #doc script').count()).toBe(0);
  expect(external).toEqual([]);

  // Use a reachable second local origin rather than an invalid DNS address:
  // an unintended cross-origin fetch must not be mistaken for a CSP rejection.
  // Chromium can throw synchronously; Firefox can return a Worker and emit
  // an asynchronous error. Never terminate before observing the outcome.
  let probeRequests = 0;
  const probeServer = createServer((_request, response) => {
    probeRequests++;
    response.writeHead(200, { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' });
    response.end('self.postMessage("cross-origin script executed");');
  });
  await new Promise<void>(done => probeServer.listen(0, '127.0.0.1', done));
  const probeUrl = 'http://127.0.0.1:' + (probeServer.address() as { port: number }).port + '/highlight.js';
  try {
    // Positive control that the script is available on the second origin.
    const probe = await page.request.get(probeUrl);
    expect(probe.ok()).toBe(true);
    expect(await probe.text()).toContain('cross-origin script executed');
    expect(probeRequests).toBe(1);
    const result = await page.evaluate(address => new Promise<string>(resolve => {
      let worker: Worker;
      try { worker = new Worker(address, { type: 'module' }); }
      catch (error) {
        resolve(error instanceof DOMException && error.name === 'SecurityError' ? 'rejected' : 'unexpected throw');
        return;
      }
      const finish = (outcome: string) => { clearTimeout(timer); worker.terminate(); resolve(outcome); };
      const timer = setTimeout(() => finish('timed out'), 3000);
      worker.addEventListener('message', () => finish('script executed'), { once: true });
      worker.addEventListener('error', event => { event.preventDefault(); finish('rejected'); }, { once: true });
    }), probeUrl);
    expect(result).toBe('rejected');
    // The only HTTP request to the probe origin must be the positive control.
    expect(probeRequests).toBe(1);
    // Browsers may emit an attempted request event for a blocked resource.
    expect(external.filter(address => address !== probeUrl)).toEqual([]);
  } finally {
    await new Promise<void>(done => probeServer.close(() => done()));
  }
});

test('canceling a view while its lazy client chunk is still loading never starts a stale worker', async ({ page }) => {
  await observeWorkers(page);
  await author(page);
  let release: (() => void) | undefined;
  const gate = new Promise<void>(done => { release = done; });
  let requested = false;
  await page.route(/\/assets\/highlight-.*\.js$/, async route => {
    requested = true;
    await gate;
    await route.continue();
  });
  await page.locator('#highlight-code').check();
  await view(page, fence(payload));
  try {
    await expect.poll(() => requested).toBe(true);
    await page.locator('#mode-edit').click();
    expect((await trace(page)).created).toHaveLength(0);
  } finally { release!(); }
  // The same lazy import can complete for the next revision, but only the new
  // snapshot creates a worker. The aborted old callback stays inert.
  await page.locator('#source').fill(fence('def next_view():\n    return 7'));
  await page.locator('#mode-view').click();
  await expect(page.locator('#share-ai')).toBeEnabled();
  await expect(page.locator(colors).first()).toBeVisible();
  expect((await trace(page)).created).toHaveLength(1);
  await expect(page.locator(code)).toHaveText('def next_view():\n    return 7');
});

function spacedChapter(count: number) {
  return Array.from({ length: count }, (_, i) => [
    '## Example ' + i, fence('def example_' + i + '():\n    return ' + i),
    ...Array.from({ length: 4 }, () => 'A paragraph separates this example from the next one.'),
  ].join('\n\n')).join('\n\n');
}

test('long authored chapters color late visible Python blocks, preserve text, and do not repeat work on reverse scroll', async ({ page }) => {
  await observeWorkers(page);
  await page.setViewportSize({ width: 390, height: 600 });
  await author(page);
  await page.locator('#highlight-code').check();
  // The small 4-fence path retains the original eager behavior, while 11 and 140 use viewport demand.
  await view(page, spacedChapter(4));
  await expect(page.locator(marker)).toHaveCount(4);
  await expect(page.locator(marker + ':has(.active-code-keyword)')).toHaveCount(4);
  await expect.poll(async () => (await trace(page)).terminated).toBe(1);
  for (const count of [11, 140]) {
    const before = await trace(page);
    await view(page, spacedChapter(count) + '\n\n' + fence('print(1)', 'python active') + '\n\n' + fence('x'.repeat(193)));
    const blocks = page.locator(marker);
    await expect(blocks).toHaveCount(count);
    const originals = await page.locator(code).allTextContents();
    const start = blocks.first();
    await start.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'auto' }));
    await expect(start.locator('.active-code-keyword').first()).toBeVisible();
    await expect.poll(async () => { const t = await trace(page); return t.created.length - t.terminated; }).toBe(0);
    const last = blocks.last();
    // The last ordinary block is neither implicitly eager nor outside the marker budget.
    expect(await last.locator('span').count()).toBe(0);
    const selectedText = () => last.evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el);
      const selected = getSelection()!; selected.removeAllRanges(); selected.addRange(range);
      const value = selected.toString(); selected.removeAllRanges(); return value;
    });
    const plainSelection = await selectedText();
    await last.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'auto' }));
    await expect(last.locator('.active-code-keyword').first()).toBeVisible();
    await expect.poll(async () => { const t = await trace(page); return t.created.length - t.terminated; }).toBe(0);
    const after = await trace(page);
    expect(after.sent - before.sent).toBeLessThan(count);
    expect(after.sent - before.sent).toBeGreaterThanOrEqual(2);
    expect(await page.locator(code).allTextContents()).toEqual(originals);
    expect(await selectedText()).toBe(plainSelection);
    expect(await page.locator(code).nth(count).locator('span').count()).toBe(0);
    expect(await page.locator(code).nth(count + 1).locator('span').count()).toBe(0);
    const countBeforeReverse = (await trace(page)).sent;
    await start.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'auto' }));
    await expect(start.locator('.active-code-keyword').first()).toBeVisible();
    // Return to the same two viewports; no new tokenization for already attempted fences.
    await page.waitForTimeout(500);
    expect((await trace(page)).sent).toBe(countBeforeReverse);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator('#doc code span[class^="active-code-"]').count()).toBeLessThanOrEqual(8192);
    const ready = await readiness(page);
    expect(ready.prematureSource).toBe(0);
    expect(ready.elapsedMs.every(ms => ms < 600)).toBe(true);
    console.log('long-view initialization max: ' + Math.max(...ready.elapsedMs).toFixed(0) + 'ms');
    console.log('viewport ' + count + ' eligible fences: ' + (after.sent - before.sent) + ' requests, ' +
      (after.created.length - before.created.length) + ' workers, text unchanged');
    if (count === 11) {
      // A chapter small enough for the cumulative budget can color every ordinary block as read.
      for (let i = 0; i < count; i++) {
        const block = blocks.nth(i);
        await block.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'auto' }));
        await expect(block.locator('.active-code-keyword').first()).toBeVisible();
        await expect.poll(async () => { const t = await trace(page); return t.created.length - t.terminated; }).toBe(0);
      }
      await expect(page.locator(marker + ':has(.active-code-keyword)')).toHaveCount(11);
      expect((await trace(page)).sent - before.sent).toBe(11);
      expect(await page.locator(code).allTextContents()).toEqual(originals);
      console.log('viewport 11/11 blocks colored on demand with exactly 11 requests');
    }
  }
});

test('long-view active worker is canceled when scrolling away; stale revision cannot color later source', async ({ page }) => {
  await observeWorkers(page, true, true);
  await page.setViewportSize({ width: 390, height: 600 });
  await author(page);
  await page.locator('#highlight-code').check();
  await view(page, spacedChapter(140));
  const blocks = page.locator(marker);
  await expect(blocks).toHaveCount(140);
  await expect.poll(() => page.evaluate(() => (window as unknown as {
    highlightScroll: { stalledSource: string; destination: string };
  }).highlightScroll)).toEqual({
    stalledSource: await blocks.first().textContent(),
    destination: await blocks.last().textContent(),
  });
  await expect.poll(async () => (await trace(page)).terminated).toBeGreaterThanOrEqual(1);
  await expect(blocks.last().locator('.active-code-keyword').first()).toBeVisible();
  const scrolled = await trace(page);
  expect(scrolled.created.length).toBeGreaterThanOrEqual(2);
  expect(scrolled.sent).toBeGreaterThanOrEqual(2);
  expect(await blocks.first().locator('span').count()).toBe(0);
  await page.locator('#mode-edit').click();
  await expect.poll(async () => { const t = await trace(page); return t.created.length - t.terminated; }).toBe(0);
  await page.locator('#source').fill(fence('def fresh():\n    return 7'));
  await page.locator('#mode-view').click();
  await expect(page.locator('#share-ai')).toBeEnabled();
  await expect(page.locator(marker + ' .active-code-keyword').first()).toBeVisible();
  await expect(page.locator(code)).toHaveText('def fresh():\n    return 7');
});

test('cold long-view worker initializes without source, then colors after a delay beyond the old source deadline', async ({ page }) => {
  await observeWorkers(page);
  await page.setViewportSize({ width: 390, height: 600 });
  await author(page);
  let delayed = false;
  await page.route(/\/assets\/python-highlight-worker-.*\.js(?:\?|$)/, async route => {
    if (!delayed) {
      delayed = true;
      // Actual locally bundled grammar asset: a controlled cold transfer delay beyond 350 ms.
      await new Promise(resolve => setTimeout(resolve, 380));
    }
    await route.continue();
  });
  await page.locator('#highlight-code').check();
  await view(page, spacedChapter(11));
  const block = page.locator(marker).first();
  await expect.poll(async () => (await readiness(page)).sent, { intervals: [20] }).toBe(1);
  await expect(block.locator('.active-code-keyword').first()).toBeVisible();
  await expect.poll(async () => (await trace(page)).terminated).toBe(1);
  const recorded = await readiness(page);
  expect(recorded.received).toBe(1);
  expect(recorded.prematureSource).toBe(0);
  expect(recorded.elapsedMs[0]).toBeGreaterThan(350);
  expect(delayed).toBe(true);
  expect(await block.textContent()).toBe('def example_0():\n    return 0\n');
  console.log('cold source-free readiness: ' + recorded.elapsedMs[0]!.toFixed(0) + 'ms; source still has its own 350ms deadline');
});
