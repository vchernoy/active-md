import { afterEach, describe, expect, it, vi } from 'vitest';
import { RenderClient } from '../src/render-client';
import { renderJob } from '../src/render-job';
import { MAX_RENDER_RESULT_BYTES, MAX_RENDER_SOURCE_BYTES, RENDER_DEADLINE_MS, WORKER_STARTUP_MS, resultFits, sourceFits, type RenderRequest } from '../src/render-protocol';
import { renderActive } from '@vchernoy/remark-active';

class FakeWorker {
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { preventDefault(): void }) => void;
  onmessageerror?: () => void;
  postMessage = vi.fn<(job: RenderRequest) => void>();
  terminate = vi.fn();
  emit(data: unknown) { this.onmessage?.({ data }); }
}
const request = (text: string, colorCode = false) => ({ text, locale: 'en-US', colorCode });
function setup() {
  const workers: FakeWorker[] = [];
  const client = new RenderClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  });
  return { workers, client };
}
const payload = { html: '<p>done</p>', messages: [] };
afterEach(() => { vi.useRealTimers(); });

describe('worker lifecycle', () => {
  it('waits for readiness, shares one request, and caches only an identical successful response', async () => {
    const { workers, client } = setup();
    const first = client.render(request('one'));
    expect(client.render(request('one'))).toBe(first);
    const worker = workers[0]!;
    expect(worker.postMessage).not.toHaveBeenCalled();
    worker.emit({ kind: 'ready' });
    const id = worker.postMessage.mock.calls[0]![0].id;
    worker.emit({ id: id + 1, kind: 'ok', payload }); // unrelated reply
    worker.emit({ id, kind: 'ok', payload });
    await expect(first).resolves.toEqual({ kind: 'ok', payload });
    await expect(client.render(request('one'))).resolves.toEqual({ kind: 'ok', payload });
    expect(worker.postMessage).toHaveBeenCalledOnce();
    const next = client.render(request('one', true));
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    worker.emit({ id: id + 1, kind: 'ok', payload });
    await expect(next).resolves.toEqual({ kind: 'ok', payload });
  });

  it('terminates a superseded busy worker and ignores even an already queued old response', async () => {
    const { workers, client } = setup();
    const first = client.render(request('one'));
    workers[0]!.emit({ kind: 'ready' });
    const id = workers[0]!.postMessage.mock.calls[0]![0].id;
    const second = client.render(request('two'));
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
    const boot = client.render(request('boot'));
    await vi.advanceTimersByTimeAsync(WORKER_STARTUP_MS);
    await expect(boot).resolves.toEqual({ kind: 'unavailable' });
    expect(workers[0]!.terminate).toHaveBeenCalledOnce();
    const slow = client.render(request('slow'));
    workers[1]!.emit({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(RENDER_DEADLINE_MS);
    await expect(slow).resolves.toEqual({ kind: 'timeout' });
    expect(workers[1]!.terminate).toHaveBeenCalledOnce();
    const failed = client.render(request('crash'));
    workers[2]!.onerror?.({ preventDefault() {} });
    await expect(failed).resolves.toEqual({ kind: 'unavailable' });
    expect(workers[2]!.terminate).toHaveBeenCalledOnce();
    const cancelled = client.render(request('queued'));
    client.cancel();
    await expect(cancelled).resolves.toEqual({ kind: 'cancelled' });
    expect(workers[3]!.terminate).toHaveBeenCalledOnce();
    const fine = client.render(request('fine'));
    workers[4]!.emit({ kind: 'ready' });
    workers[4]!.emit({ id: workers[4]!.postMessage.mock.calls[0]![0].id, kind: 'ok', payload });
    await expect(fine).resolves.toEqual({ kind: 'ok', payload });
  });

  it('refuses an invalid result from the current worker rather than handing it to the preview', async () => {
    const { client, workers } = setup();
    const render = client.render(request('one'));
    const worker = workers[0]!;
    worker.emit({ kind: 'ready' });
    worker.emit({ id: worker.postMessage.mock.calls[0]![0].id, kind: 'ok', payload: { html: [] } });
    await expect(render).resolves.toEqual({ kind: 'unavailable' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('refuses oversized source without starting a worker; constructor failure has no fallback', async () => {
    const { workers, client } = setup();
    await expect(client.render(request('a'.repeat(MAX_RENDER_SOURCE_BYTES + 1)))).resolves.toEqual({ kind: 'source-size' });
    expect(workers).toHaveLength(0);
    await expect(new RenderClient(() => { throw new Error('no worker'); }).render(request('valid'))).resolves.toEqual({ kind: 'unavailable' });
  });
});

it('returns precisely the sanitized public result and quiz manifest, not a Program', () => {
  const text = ['# Hello', '', '<script>alert(1)</script>', '', '\x60\x60\x60calc', 'input x = 2', '\x60\x60\x60', '',
    ':edit{input=x} :value[x]', '', ':::question{type=number}', 'How much?', '', ':answer[x]', ':::', '', '::quiz-submit[Check]'].join('\n');
  const expected = renderActive(text, { locale: 'en-US', output: 'htmlAndMathml', quizManifest: true, highlightCode: false });
  const result = renderJob({ id: 1, ...request(text) });
  expect(result).toEqual({ kind: 'ok', payload: { html: expected.html, messages: expected.messages, quiz: expected.quiz } });
  expect(expected.quiz?.groups).toHaveLength(1);
  expect(expected.html).not.toContain('<script>');
  expect(renderJob({ id: 2, ...request('\x60\x60\x60calc\nx = missingName\n\x60\x60\x60') })).toMatchObject({
    kind: 'ok', payload: { messages: [{ message: expect.stringContaining('missingName'), line: 2, severity: 'error' }] },
  });
});

it('checks UTF-8 and whole serialized response bounds', () => {
  expect(sourceFits('é'.repeat(MAX_RENDER_SOURCE_BYTES / 2))).toBe(true);
  expect(sourceFits('é'.repeat(MAX_RENDER_SOURCE_BYTES / 2 + 1))).toBe(false);
  expect(resultFits(payload)).toBe(true);
  expect(resultFits({ html: 'x'.repeat(MAX_RENDER_RESULT_BYTES), messages: [] })).toBe(false);
  expect(resultFits({ html: '', messages: Array(2001).fill({ message: 'error', severity: 'error' }) })).toBe(false);
});
