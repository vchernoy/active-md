import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRenderClient, RENDER_WORKER_LIMITS, type RenderClientOptions } from '../src/render.js';
import { renderJob } from '../src/render-job.js';
import { serveRender } from '../src/render-worker.js';
import { resultFits, sourceFits, type RenderRequest } from '../src/render-protocol.js';
import { renderActive } from '@vchernoy/remark-active';
import { DEFAULT_LIMITS } from '@vchernoy/calc';

const { maxSourceBytes, maxResultBytes, maxMessages, deadlineMs, startupMs } = RENDER_WORKER_LIMITS;
class FakeWorker {
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { preventDefault(): void }) => void;
  onmessageerror?: () => void;
  postMessage = vi.fn<(job: RenderRequest) => void>();
  terminate = vi.fn();
  emit(data: unknown) { this.onmessage?.({ data }); }
}
const request = (markdown: string, colorCode = false) => [markdown, { locale: 'en-US', highlightCode: colorCode }] as const;
function setup(limits: Omit<RenderClientOptions, 'createWorker'> = {}) {
  const workers: FakeWorker[] = [];
  const client = createRenderClient({ ...limits, createWorker: () => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  } });
  return { workers, client };
}
const payload = { html: '<p>done</p>', messages: [] };
afterEach(() => { vi.useRealTimers(); });

describe('worker lifecycle', () => {
  it('waits for readiness, shares one request, and caches only an identical successful response', async () => {
    const { workers, client } = setup();
    const first = client.render(...request('one'));
    expect(client.render(...request('one'))).toBe(first);
    const worker = workers[0]!;
    expect(worker.postMessage).not.toHaveBeenCalled();
    worker.emit({ kind: 'ready' });
    const id = worker.postMessage.mock.calls[0]![0].id;
    worker.emit({ id: id + 1, kind: 'ok', payload }); // unrelated reply
    worker.emit({ id, kind: 'ok', payload });
    await expect(first).resolves.toEqual({ kind: 'ok', payload });
    await expect(client.render(...request('one'))).resolves.toEqual({ kind: 'ok', payload });
    expect(worker.postMessage).toHaveBeenCalledOnce();
    const next = client.render(...request('one', true));
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    worker.emit({ id: id + 1, kind: 'ok', payload });
    await expect(next).resolves.toEqual({ kind: 'ok', payload });
  });

  it('terminates a superseded busy worker and ignores even an already queued old response', async () => {
    const { workers, client } = setup();
    const first = client.render(...request('one'));
    workers[0]!.emit({ kind: 'ready' });
    const id = workers[0]!.postMessage.mock.calls[0]![0].id;
    const second = client.render(...request('two'));
    await expect(first).resolves.toEqual({ kind: 'cancelled' });
    expect(workers[0]!.terminate).toHaveBeenCalledOnce();
    workers[0]!.emit({ id, kind: 'ok', payload });
    workers[1]!.emit({ kind: 'ready' });
    const secondId = workers[1]!.postMessage.mock.calls[0]![0].id;
    workers[1]!.emit({ id: secondId, kind: 'ok', payload: { ...payload, html: 'two' } });
    await expect(second).resolves.toMatchObject({ payload: { html: 'two' } });
  });

  it('kills the worker on startup failure, render deadline, error and cancellation, then recovers', async () => {
    vi.useFakeTimers();
    const { workers, client } = setup();
    const boot = client.render(...request('boot'));
    await vi.advanceTimersByTimeAsync(startupMs);
    await expect(boot).resolves.toEqual({ kind: 'unavailable' });
    expect(workers[0]!.terminate).toHaveBeenCalledOnce();
    const slow = client.render(...request('slow'));
    workers[1]!.emit({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(deadlineMs);
    await expect(slow).resolves.toEqual({ kind: 'timeout' });
    expect(workers[1]!.terminate).toHaveBeenCalledOnce();
    const failed = client.render(...request('crash'));
    workers[2]!.onerror?.({ preventDefault() {} });
    await expect(failed).resolves.toEqual({ kind: 'unavailable' });
    expect(workers[2]!.terminate).toHaveBeenCalledOnce();
    const cancelled = client.render(...request('queued'));
    client.cancel();
    await expect(cancelled).resolves.toEqual({ kind: 'cancelled' });
    expect(workers[3]!.terminate).toHaveBeenCalledOnce();
    const fine = client.render(...request('fine'));
    workers[4]!.emit({ kind: 'ready' });
    workers[4]!.emit({ id: workers[4]!.postMessage.mock.calls[0]![0].id, kind: 'ok', payload });
    await expect(fine).resolves.toEqual({ kind: 'ok', payload });
  });

  it('refuses an invalid result from the current worker rather than handing it to the preview', async () => {
    const { client, workers } = setup();
    const render = client.render(...request('one'));
    const worker = workers[0]!;
    worker.emit({ kind: 'ready' });
    worker.emit({ id: worker.postMessage.mock.calls[0]![0].id, kind: 'ok', payload: { html: [] } });
    await expect(render).resolves.toEqual({ kind: 'unavailable' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('refuses oversized source without starting a worker; constructor failure has no fallback', async () => {
    const { workers, client } = setup();
    await expect(client.render(...request('a'.repeat(maxSourceBytes + 1)))).resolves.toEqual({ kind: 'source-size' });
    expect(workers).toHaveLength(0);
    await expect(createRenderClient({ createWorker: () => { throw new Error('no worker'); } }).render(...request('valid'))).resolves.toEqual({ kind: 'unavailable' });
  });
});

const job = (markdown: string, over: Partial<RenderRequest['bounds']> = {}): Omit<RenderRequest, 'id'> => ({
  markdown, options: { locale: 'en-US', quizManifest: true }, bounds: { maxSourceBytes, maxResultBytes, maxMessages, ...over },
});

it('returns precisely the sanitized public result and quiz manifest, not a Program', () => {
  const text = ['# Hello', '', '<script>alert(1)</script>', '', '[x](javascript:alert(1))', '', '```calc', 'input x = 2', '```', '',
    ':edit{input=x} :value[x]', '', ':::question{type=number}', 'How much?', '', ':answer[x]', ':::', '', '::quiz-submit[Check]'].join('\n');
  const expected = renderActive(text, { locale: 'en-US', quizManifest: true });
  expect(renderJob(job(text))).toEqual({ kind: 'ok', payload: { html: expected.html, messages: expected.messages, quiz: expected.quiz } });
  expect(expected.quiz?.groups).toHaveLength(1);
  expect(expected.html).not.toContain('<script>');
  expect(expected.html).not.toContain('javascript:');
  expect(renderJob(job('```calc\nx = missingName\n```'))).toMatchObject({
    kind: 'ok', payload: { messages: [{ message: expect.stringContaining('missingName'), line: 2, severity: 'error' }] },
  });
});

it('bounds source and result in the worker, and reports a renderer throw without its text', () => {
  expect(renderJob(job('# Long enough', { maxSourceBytes: 4 }))).toEqual({ kind: 'source-size' });
  expect(renderJob(job('# Hi', { maxResultBytes: 4 }))).toEqual({ kind: 'result-size' });
  expect(renderJob(job('```calc\nx = a\ny = b\n```', { maxMessages: 1 }))).toEqual({ kind: 'result-size' });
  expect(renderJob({ ...job('secret'), options: { get locale(): string { throw new Error('secret'); } } })).toEqual({ kind: 'render-error' });
});

it('omits HTML in diagnosticsOnly mode and caches it separately from full renders (#750)', async () => {
  const md = '# Title\n\n```calc\nx = missingName\n```';
  expect(renderJob(job(md, { maxResultBytes: 256 }))).toEqual({ kind: 'result-size' });
  const diag = renderJob({ ...job(md, { maxResultBytes: 256 }), diagnosticsOnly: true });
  expect(diag).toMatchObject({
    kind: 'ok',
    payload: { html: '', messages: [{ severity: 'error', message: expect.stringContaining('missingName') }] },
  });
  const { client, workers } = setup();
  const diagCall = client.render(md, { locale: 'en-US' }, { diagnosticsOnly: true });
  workers[0]!.emit({ kind: 'ready' });
  expect(workers[0]!.postMessage.mock.calls[0]![0]).toMatchObject({ diagnosticsOnly: true });
  workers[0]!.emit({ id: workers[0]!.postMessage.mock.calls[0]![0].id, kind: 'ok', payload: { html: '', messages: [] } });
  await expect(diagCall).resolves.toEqual({ kind: 'ok', payload: { html: '', messages: [] } });

  await expect(client.render(md, { locale: 'en-US' }, { diagnosticsOnly: true })).resolves.toEqual({ kind: 'ok', payload: { html: '', messages: [] } });
  expect(workers[0]!.postMessage).toHaveBeenCalledOnce();

  const fullCall = client.render(md, { locale: 'en-US' });
  expect(workers[0]!.postMessage).toHaveBeenCalledTimes(2);
  expect(workers[0]!.postMessage.mock.calls[1]![0].diagnosticsOnly).toBeUndefined();
  workers[0]!.emit({ id: workers[0]!.postMessage.mock.calls[1]![0].id, kind: 'ok', payload });
  await expect(fullCall).resolves.toEqual({ kind: 'ok', payload });
  client.close();
});

it('retains quiz metadata and enforces non-HTML bounds in diagnostics-only replies (#750)', () => {
  const md = ':::question{type=number}\nHow much?\n\n:answer[2]\n:::\n\n::quiz-submit[Check]';
  const rendered = renderActive(md, { locale: 'en-US', quizManifest: true });
  expect(rendered.quiz?.groups).toHaveLength(1);
  const request = { ...job(md), diagnosticsOnly: true as const };
  expect(renderJob(request)).toEqual({ kind: 'ok', payload: { html: '', messages: rendered.messages, quiz: rendered.quiz } });
  const bytes = new TextEncoder().encode(JSON.stringify({ html: '', messages: rendered.messages, quiz: rendered.quiz })).length;
  expect(renderJob({ ...request, bounds: { ...request.bounds, maxResultBytes: bytes } }).kind).toBe('ok');
  expect(renderJob({ ...request, bounds: { ...request.bounds, maxResultBytes: bytes - 1 } })).toEqual({ kind: 'result-size' });
  expect(renderJob({ ...request, bounds: { ...request.bounds, maxSourceBytes: 1 } })).toEqual({ kind: 'source-size' });
  const errors = '```calc\nx = missingOne\ny = missingTwo\n```';
  expect(renderJob({ ...job(errors, { maxMessages: 1 }), diagnosticsOnly: true })).toEqual({ kind: 'result-size' });
});

it('serves requests from a worker scope after announcing readiness', () => {
  const scope = { onmessage: null as ((event: { data: unknown }) => void) | null, postMessage: vi.fn() };
  serveRender(scope);
  expect(scope.postMessage.mock.calls).toEqual([[{ kind: 'ready' }]]);
  scope.onmessage!({ data: null });
  scope.onmessage!({ data: { markdown: 'no id' } });
  expect(scope.postMessage).toHaveBeenCalledOnce();
  scope.onmessage!({ data: { id: 7, ...job('# Hi') } });
  expect(scope.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ id: 7, kind: 'ok' }));
});

it('takes the host limits, sends the bounds to the worker and refuses unusable limits', async () => {
  vi.useFakeTimers();
  const { client, workers } = setup({ maxSourceBytes: 8, startupMs: 50, deadlineMs: 20 });
  await expect(client.render('123456789')).resolves.toEqual({ kind: 'source-size' });
  expect(workers).toHaveLength(0);
  const slow = client.render('12345678');
  workers[0]!.emit({ kind: 'ready' });
  expect(workers[0]!.postMessage.mock.calls[0]![0]).toMatchObject({ bounds: { maxSourceBytes: 8, maxResultBytes, maxMessages }, options: {} });
  await vi.advanceTimersByTimeAsync(20);
  await expect(slow).resolves.toEqual({ kind: 'timeout' });
  for (const bad of [{ deadlineMs: Infinity }, { startupMs: 2 ** 31 }, { maxSourceBytes: 0 }, { maxResultBytes: 1.5 }, { maxMessages: NaN }]) {
    expect(() => setup(bad)).toThrow(RangeError);
  }
});

it('close terminates an idle worker and drops the cache; a later render starts another', async () => {
  const { client, workers } = setup();
  const first = client.render('one');
  workers[0]!.emit({ kind: 'ready' });
  workers[0]!.emit({ id: workers[0]!.postMessage.mock.calls[0]![0].id, kind: 'ok', payload });
  await first;
  client.close();
  expect(workers[0]!.terminate).toHaveBeenCalledOnce();
  void client.render('one');
  expect(workers).toHaveLength(2);
  client.close();
});

it('renders and caches the options as they were at the call, however the caller changes them later', async () => {
  const { client, workers } = setup();
  const options = { locale: 'en-US', limits: { ...DEFAULT_LIMITS } };
  const first = client.render('one', options);
  options.locale = 'de-DE';
  options.limits.maxSteps = 1;
  const worker = workers[0]!;
  worker.emit({ kind: 'ready' });
  const sent = worker.postMessage.mock.calls[0]![0];
  expect(sent.options).toEqual({ locale: 'en-US', limits: DEFAULT_LIMITS });
  worker.emit({ id: sent.id, kind: 'ok', payload });
  await first;
  await client.render('one', { locale: 'en-US', limits: { ...DEFAULT_LIMITS } });
  expect(worker.postMessage).toHaveBeenCalledOnce();
  void client.render('one', options);
  expect(worker.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ options }));
  client.close();
});

it('canonicalizes option key order for caching and isolates cached payloads from caller mutation', async () => {
  const { client, workers } = setup();
  const first = client.render('doc', {
    locale: 'en-US',
    highlightCode: false,
    limits: { maxSourceLength: 100, maxDefinitions: 10, maxSteps: 1000, maxDepth: 20 },
  });
  const worker = workers[0]!;
  worker.emit({ kind: 'ready' });
  const id = worker.postMessage.mock.calls[0]![0].id;
  worker.emit({ id, kind: 'ok', payload: { html: '<p>ok</p>', messages: [{ severity: 'warning', message: 'note' }] } });
  const out1 = await first;
  expect(out1.kind).toBe('ok');
  if (out1.kind === 'ok') out1.payload.messages.push({ severity: 'error', message: 'mutated' });

  const out2 = await client.render('doc', {
    limits: { maxDepth: 20, maxSteps: 1000, maxDefinitions: 10, maxSourceLength: 100 },
    highlightCode: false,
    locale: 'en-US',
  });
  expect(worker.postMessage).toHaveBeenCalledOnce();
  expect(out2).toEqual({ kind: 'ok', payload: { html: '<p>ok</p>', messages: [{ severity: 'warning', message: 'note' }] } });
  if (out2.kind === 'ok') out2.payload.messages.length = 0;

  const out3 = await client.render('doc', {
    highlightCode: false,
    locale: 'en-US',
    limits: { maxSourceLength: 100, maxDepth: 20, maxDefinitions: 10, maxSteps: 1000 },
  });
  expect(worker.postMessage).toHaveBeenCalledOnce();
  expect(out3).toEqual({ kind: 'ok', payload: { html: '<p>ok</p>', messages: [{ severity: 'warning', message: 'note' }] } });
  if (out3.kind === 'ok') out3.payload.messages[0]!.message = 'mutated-nested';

  const nullProto = Object.create(null) as Record<string, unknown>;
  nullProto.limits = { maxSteps: 1000, maxDepth: 20, maxSourceLength: 100, maxDefinitions: 10 };
  nullProto.highlightCode = false;
  nullProto.locale = 'en-US';
  const out4 = await client.render('doc', nullProto as Parameters<typeof client.render>[1]);
  expect(worker.postMessage).toHaveBeenCalledOnce();
  expect(out4).toEqual({ kind: 'ok', payload: { html: '<p>ok</p>', messages: [{ severity: 'warning', message: 'note' }] } });

  // Own "__proto__" key must not collide with an empty option object.
  const protoOpts = JSON.parse('{"__proto__":{"a":1}}') as Parameters<typeof client.render>[1];
  const emptyCall = client.render('proto', {});
  workers[0]!.emit({ id: worker.postMessage.mock.calls[1]![0].id, kind: 'ok', payload });
  await emptyCall;
  const protoCall = client.render('proto', protoOpts);
  expect(worker.postMessage).toHaveBeenCalledTimes(3);
  workers[0]!.emit({ id: worker.postMessage.mock.calls[2]![0].id, kind: 'ok', payload });
  await protoCall;

  // Circular options return unavailable without crashing.
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  await expect(client.render('doc', circular as Parameters<typeof client.render>[1])).resolves.toEqual({ kind: 'unavailable' });
  client.close();
});

it('answers a non-string source without throwing or disturbing the running render', async () => {
  const { client, workers } = setup();
  const running = client.render('one');
  for (const bad of [undefined, null, 5]) {
    await expect(client.render(bad as unknown as string)).resolves.toEqual({ kind: 'render-error' });
  }
  workers[0]!.emit({ kind: 'ready' });
  workers[0]!.emit({ id: workers[0]!.postMessage.mock.calls[0]![0].id, kind: 'ok', payload });
  await expect(running).resolves.toEqual({ kind: 'ok', payload });
});

it('never imports the renderer on the page side', () => {
  for (const file of ['render.ts', 'render-protocol.ts']) {
    const source = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
    expect(source.match(/^(import|export)(?! type)[^\n]*from '@vchernoy\/remark-active[^\n]*$/gm)).toBeNull();
  }
});

it('checks UTF-8 and whole serialized response bounds', () => {
  expect(sourceFits('é'.repeat(maxSourceBytes / 2), maxSourceBytes)).toBe(true);
  expect(sourceFits('é'.repeat(maxSourceBytes / 2 + 1), maxSourceBytes)).toBe(false);
  expect(resultFits(payload, maxResultBytes, maxMessages)).toBe(true);
  expect(resultFits({ html: 'x'.repeat(maxResultBytes), messages: [] }, maxResultBytes, maxMessages)).toBe(false);
  expect(resultFits({ html: '', messages: Array(2001).fill({ message: 'error', severity: 'error' }) }, maxResultBytes, maxMessages)).toBe(false);
});
