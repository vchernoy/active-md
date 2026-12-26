import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { decodeShare, encodeDocument } from '../apps/playground/src/share';

let server: Server;
let directory: string;
let url: string;
// Test the actual same-origin production Worker asset under the shipped CSP.
test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'active-md-render-worker-'));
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

// Same nested-image shape as the #678 research, bounded here to ~32 KiB. The
// parser is actually executing in the Worker and the parent can independently kill it.
const hostile = '!['.repeat(5461) + 'x' + '](b)'.repeat(5461);
type Audit = { created: number; terminated: number; sent: number; probe: number; probeWhileRendering: boolean };
const audit = (page: Page) => page.evaluate(() => (window as unknown as { renderAudit: Audit }).renderAudit);

async function observe(page: Page, failFirst = false) {
  await page.addInitScript(fail => {
    const Native = window.Worker;
    const state: Audit = { created: 0, terminated: 0, sent: 0, probe: -1, probeWhileRendering: false };
    Object.assign(window, { renderAudit: state });
    window.Worker = class Observed extends Native {
      private readonly rendering: boolean;
      constructor(path: string | URL, options?: WorkerOptions) {
        const rendering = String(path).includes('render-worker');
        if (rendering) state.created++;
        // Real Worker initialization error; no fake render reply or altered parser.
        super(rendering && fail && state.created === 1 ? new URL('missing-render-worker.js', location.href) : path, options);
        this.rendering = rendering;
      }
      override postMessage(message: unknown, transfer?: Transferable[] | StructuredSerializeOptions): void {
        if (this.rendering) {
          state.sent++;
          const request = message as { markdown?: string };
          if (request.markdown?.startsWith('![')) {
            const start = performance.now();
            setTimeout(() => {
              // Exercise a host DOM change during parser work, not just receipt of a timeout.
              const style = document.getElementById('doc-style') as HTMLSelectElement;
              style.value = 'notebook';
              style.dispatchEvent(new Event('change'));
              state.probe = performance.now() - start;
              state.probeWhileRendering = document.getElementById('render-state')!.textContent!.startsWith('Rendering');
            }, 100);
          }
        }
        if (transfer === undefined) super.postMessage(message);
        else super.postMessage(message, transfer as Transferable[]);
      }
      override terminate(): void { if (this.rendering) state.terminated++; super.terminate(); }
    };
  }, failFirst);
}
async function ready(page: Page) {
  await expect(page.locator('#share-ai')).toBeEnabled();
  await expect(page.locator('#render-state')).toBeEmpty();
}
async function author(page: Page, text: string) {
  await page.locator('#mode-edit').click();
  await page.locator('#source').fill(text);
  await page.locator('#mode-view').click();
}

test('a hostile Markdown render times out off-thread, preserves source and an inactive previous preview, and recovers', async ({ page }) => {
  await observe(page);
  await page.goto(url + '?playground');
  await ready(page);
  await expect(page.locator('#doc h1')).toHaveText('Compound interest');
  const before = await audit(page);
  await author(page, hostile);
  await expect.poll(async () => (await audit(page)).sent).toBeGreaterThan(before.sent);
  await expect.poll(async () => (await audit(page)).probe).toBeGreaterThanOrEqual(0);
  const during = await audit(page);
  expect(during.probe).toBeLessThan(2000);
  expect(during.probeWhileRendering).toBe(true);
  await expect(page.locator('#doc')).toHaveAttribute('data-active-style', 'notebook');
  await expect(page.locator('#render-state')).toContainText(/timed out.*last completed preview/i, { timeout: 15000 });
  expect((await audit(page)).terminated).toBeGreaterThan(before.terminated);
  await expect(page.locator('#doc h1')).toHaveText('Compound interest');
  expect(await page.locator('#doc').evaluate(el => (el as HTMLElement).inert)).toBe(true);
  await expect(page.locator('#share-ai')).toBeDisabled();
  await expect(page.locator('#reset-values')).toBeDisabled();
  // Even an explicit request to include values may not share the old preview.
  await page.locator('#share-values').check();
  await page.locator('#share').click();
  await expect(page.locator('#status')).toContainText('Could not render current values', { timeout: 15000 });
  await expect(page).not.toHaveURL(/#doc=/);
  await page.locator('#share-values').uncheck();
  await page.locator('#share').click();
  await expect(page).toHaveURL(/#doc=/);
  await expect(page).not.toHaveURL(/&in=|&s=/);
  await page.locator('#mode-edit').click();
  await expect(page.locator('#source')).toHaveValue(hostile);
  expect(await page.evaluate(() => localStorage.getItem('active-md.playground.source.v1'))).toBe(hostile);
  await page.locator('#source').fill('# Recovery\n\n: value without a directive.');
  await page.locator('#mode-view').click();
  await ready(page);
  await expect(page.locator('#doc h1')).toHaveText('Recovery');
  expect(await page.locator('#doc').evaluate(el => (el as HTMLElement).inert)).toBe(false);
});

test('a newer source supersedes actual parser work; obsolete results cannot replace diagnostics or preview', async ({ page }) => {
  await observe(page);
  await page.goto(url + '?playground=edit');
  await expect(page.locator('#problems-title')).toHaveText('No problems');
  const before = await audit(page);
  await page.locator('#source').fill(hostile);
  await expect.poll(async () => (await audit(page)).sent).toBeGreaterThan(before.sent);
  await page.locator('#source').fill('\x60\x60\x60calc\nx = newestMissing\n\x60\x60\x60');
  await expect(page.locator('#problems button').filter({ hasText: 'newestMissing' })).toBeVisible({ timeout: 15000 });
  expect((await audit(page)).terminated).toBeGreaterThan(before.terminated);
  await page.locator('#source').fill('# Fresh\n\n\x60\x60\x60calc\ninput x = 2\n\x60\x60\x60\n\n:edit{input=x} :value[x * 10]');
  await page.locator('#mode-view').click();
  await ready(page);
  await expect(page.locator('#doc h1')).toHaveText('Fresh');
  await page.locator('[data-active-input="x"]').fill('3');
  await expect(page.locator('output')).toHaveText('30');
  await page.locator('#mode-edit').click();
  await expect(page.locator('#problems-title')).toHaveText('No problems');
});

test('Worker load failure refuses the render instead of falling back synchronously; next attempt works', async ({ page }) => {
  await observe(page, true);
  await page.goto(url + '?playground=edit');
  await expect(page.locator('#problems-title')).toContainText('worker could not start', { timeout: 15000 });
  expect((await audit(page)).sent).toBe(0);
  expect((await audit(page)).terminated).toBe(1);
  await page.locator('#source').fill('# Next valid document');
  await page.locator('#mode-view').click();
  await ready(page);
  await expect(page.locator('#doc h1')).toHaveText('Next valid document');
});

test('Edit share validates current inputs through the worker and View AI copy uses the mounted manifest', async ({ page, context }) => {
  await observe(page);
  await page.goto(url + '?playground=edit');
  await expect(page.locator('#problems-title')).toHaveText('No problems');
  const before = await audit(page);
  const text = '# Shared\n\nNamed references: &copy; &NotEqualTilde; &notit;.\n\n\x60\x60\x60calc\ninput x = 7 in 1..10\n\x60\x60\x60\n\n:edit{input=x} :value[x * 2]';
  await page.locator('#source').fill(text);
  await page.locator('#share-values').check();
  await page.locator('#share').click();
  await expect(page).toHaveURL(/#doc=.*&in=/);
  expect((await audit(page)).sent).toBeGreaterThan(before.sent);
  const recipient = await context.newPage();
  await recipient.goto(page.url());
  await ready(recipient);
  await expect(recipient.locator('output')).toHaveText('14');
  await expect(recipient.locator('#doc')).toContainText('Named references: © ≂̸ &notit;.');
  await recipient.close();
  await page.locator('#mode-view').click();
  await ready(page);
  await page.locator('[data-active-input="x"]').fill('8');
  const beforeCopy = await audit(page);
  await page.locator('#share-ai').click();
  await expect.poll(async () => (await page.locator('#share-ai-fallback').isVisible()) ||
    (await page.locator('#status').textContent())?.includes('Copied')).toBe(true);
  expect((await audit(page)).sent).toBe(beforeCopy.sent);
});

test('failed first shared View never forwards unaccepted sender values or quiz answers from Edit', async ({ page }) => {
  await observe(page, true);
  const text = '# Shared quiz\n\n```calc\ninput x = 7 in 1..10\n```\n\n:edit{input=x} :value[x * 2]\n\n' +
    ':::question{type=number}\nWhat is ten?\n\n:answer[10]\n:::\n\n::quiz-submit[Check]';
  const rawQuiz = { groups: [{ id: 'unrelated', fingerprint: 'unrelated', status: 'checked', responses: ['other response'] }] };
  const hash = await encodeDocument(text, new Map([['x', 99], ['unrelated', 42]]), rawQuiz);
  await page.goto(url + hash);
  await expect(page.locator('#render-state')).toContainText('worker could not start', { timeout: 15000 });
  await page.locator('#mode-edit').click();
  await expect(page.locator('#problems-title')).toHaveText('No problems');
  await expect(page.locator('#share-quiz-label')).toBeVisible();

  // Each opt-in is independently refused. The unchanged incoming hash is not a newly made link.
  await page.locator('#share-values').check();
  await page.locator('#share').click();
  await expect(page.locator('#status')).toContainText('Open View successfully');
  expect(new URL(page.url()).hash).toBe(hash);
  await page.locator('#share-values').uncheck();
  await page.locator('#share-quiz').check();
  await page.locator('#share').click();
  await expect(page.locator('#status')).toContainText('Open View successfully');
  expect(new URL(page.url()).hash).toBe(hash);

  // Source-only is still available and carries neither raw snapshot.
  await page.locator('#share-quiz').uncheck();
  await page.locator('#share').click();
  await expect(page).not.toHaveURL(/&in=|&s=|&quiz=/);
  const sourceOnly = await decodeShare(new URL(page.url()).hash);
  expect(sourceOnly).toEqual({ text });

  // Recovering View validates both candidates. Only the accepted input is shared;
  // the unrelated quiz group is discarded, even after returning to Edit.
  await page.locator('#mode-view').click();
  await ready(page);
  await expect(page.locator('[data-active-input="x"]')).toHaveValue('7');
  await expect(page.locator('#doc output')).toHaveText('14');
  await expect(page.locator('#doc').getByRole('button', { name: 'Start' })).toBeVisible();
  await page.locator('#mode-edit').click();
  await expect(page.locator('#problems-title')).toHaveText('No problems');
  await page.locator('#share-values').check();
  await page.locator('#share-quiz').check();
  await page.locator('#share').click();
  await expect(page).toHaveURL(/&in=/);
  const accepted = await decodeShare(new URL(page.url()).hash);
  expect(accepted?.text).toBe(text);
  expect([...accepted!.inputs!]).toEqual([['x', 7]]);
  expect(accepted?.quiz).toBeUndefined();
});
