// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { highlightCode } from '../src/highlight.js';
import { pythonHighlightReply } from '../src/highlight-worker.js';
import { CODE_HIGHLIGHT_LIMITS as LIMITS } from '@vchernoy/remark-active/highlight';
import { validHighlightSegments } from '../src/highlight-protocol.js';

class TestWorker extends EventTarget {
  sends: { id: number; source: string }[] = [];
  stopped = 0;
  postMessage(message: { id: number; source: string }) { this.sends.push(message); }
  terminate() { this.stopped++; }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })); }
  asWorker() { return this as unknown as Worker; }
}
const fence = (code: string, language = 'python') => '```' + language + '\n' + code + '\n```';
function mounted(markdown: string, enabled = true) {
  const root = document.createElement('div');
  root.innerHTML = renderActive(markdown, { highlightCode: enabled }).html;
  document.body.append(root);
  return root;
}
const colored = (root: HTMLElement) => root.querySelectorAll('code > span[class^="active-code-"]');
afterEach(() => { document.getSelection()?.removeAllRanges(); document.body.replaceChildren(); });

it('worker only accepts bounded fixed-grammar requests, returns exact text/role pairs and falls back after token amplification', () => {
  const source = 'def greet(name):\n    # <script>{{x}}</script> 😀\n    return f"Hi {name}"\n';
  const reply = pythonHighlightReply({ id: 1, source })!;
  expect(validHighlightSegments(reply.segments, source)).toBe(true);
  expect(validHighlightSegments([['keyword', '\ud83d'], ['comment', '\ude00']], '😀')).toBe(false);
  expect(reply.segments?.some(([role]) => role === 'keyword')).toBe(true);
  expect(reply.segments?.some(([role]) => role === 'comment')).toBe(true);
  expect(pythonHighlightReply({ id: 1, source: 'x'.repeat(LIMITS.line + 1) })).toBeUndefined();
  expect(pythonHighlightReply({ id: 0, source })).toBeUndefined();
  expect(pythonHighlightReply({ id: LIMITS.blocks + 1, source })).toBeUndefined();
  const stress = Array.from({ length: 10 }, () => 'f"' + '{"'.repeat(90)).join('\n');
  expect(pythonHighlightReply({ id: 1, source: stress })?.segments).toBeNull();
});

it('does not construct a worker for unavailable, unmarked, unsupported or detached code', async () => {
  const noWorker = () => { throw new Error('unexpected worker'); };
  let created = 0;
  const createWorker = () => { created++; return noWorker(); };
  const sources = [mounted('prose'), mounted(fence('print(1)'), false), mounted(fence('print(2)', 'python active')), mounted(fence('print(1)', 'js'))];
  const detached = mounted(fence('print(9)'));
  detached.remove(); sources.push(detached);
  for (const root of sources) await highlightCode(root, { createWorker });
  expect(created).toBe(0);
});

it('uses one worker, one request at a time, preserves literal text and never inserts reply HTML', async () => {
  const source = 'def greet(name):\n    return "<b>{{x}}</b>"';
  const root = mounted(fence(source) + '\n\n' + fence('print("hello")', 'py') + '\n\n' + fence(source, 'python active'));
  const originals = [...root.querySelectorAll('pre code')].map(e => e.textContent);
  const worker = new TestWorker();
  const promise = highlightCode(root, { createWorker: () => worker.asWorker() });
  expect(worker.sends).toHaveLength(1);
  worker.reply(pythonHighlightReply(worker.sends[0]));
  await Promise.resolve();
  expect(worker.sends).toHaveLength(2);
  worker.reply(pythonHighlightReply(worker.sends[1]));
  await promise;
  expect(worker.sends).toHaveLength(2);
  expect(worker.stopped).toBe(1);
  expect(colored(root).length).toBeGreaterThan(0);
  expect(root.querySelectorAll('pre code b, pre code script')).toHaveLength(0);
  expect([...root.querySelectorAll('pre code')].map(e => e.textContent)).toEqual(originals);
  expect(root.querySelectorAll('pre code')[2]?.querySelectorAll('span')).toHaveLength(0);
});

it.each([
  [['<img src=x>', 'print(1)\n']],
  [['keyword', '<script>alert(1)</script>']],
  Array.from({ length: LIMITS.nodes + 1 }, () => ['keyword', 'x']),
  [['keyword', 'print(1)\nextra']],
  [['keyword', '']],
].map(segments => ({ segments })))('falls back for malformed/non-faithful reply %#', async ({ segments }) => {
  const root = mounted(fence('print(1)'));
  const original = root.innerHTML;
  const worker = new TestWorker();
  const promise = highlightCode(root, { createWorker: () => worker.asWorker() });
  worker.reply({ id: 1, segments });
  await promise;
  expect(root.innerHTML).toBe(original);
  expect(worker.stopped).toBe(1);
});

it('terminates on deadline and keeps later fences plain without blocking the main thread', async () => {
  const root = mounted(fence('print(1)') + '\n\n' + fence('print(2)'));
  const original = root.innerHTML;
  const worker = new TestWorker();
  let responsive = false;
  setTimeout(() => { responsive = true; }, 10);
  await highlightCode(root, { createWorker: () => worker.asWorker() });
  expect(responsive).toBe(true);
  expect(worker.stopped).toBe(1);
  expect(worker.sends).toHaveLength(1);
  expect(root.innerHTML).toBe(original);
});

it('cancels previous revisions synchronously and refuses stale/mismatched text even without a host abort', async () => {
  const root = mounted(fence('print("old")'));
  const worker1 = new TestWorker();
  const old = highlightCode(root, { createWorker: () => worker1.asWorker() });
  root.innerHTML = renderActive(fence('print("new")'), { highlightCode: true }).html;
  const worker2 = new TestWorker();
  const current = highlightCode(root, { createWorker: () => worker2.asWorker() });
  expect(worker1.stopped).toBe(1);
  worker1.reply(pythonHighlightReply(worker1.sends[0]));
  worker2.reply(pythonHighlightReply(worker2.sends[0]));
  await Promise.all([old, current]);
  expect(root.querySelector('code')?.textContent).toBe('print("new")\n');
  expect(colored(root).length).toBeGreaterThan(0);
  expect(worker1.stopped).toBe(1);

  root.innerHTML = renderActive(fence('print(1)'), { highlightCode: true }).html;
  const third = new TestWorker();
  const result = highlightCode(root, { createWorker: () => third.asWorker() });
  root.querySelector('code')!.textContent = 'print(9)\n';
  third.reply(pythonHighlightReply(third.sends[0]));
  await result;
  expect(root.querySelector('code')?.textContent).toBe('print(9)\n');
  expect(colored(root)).toHaveLength(0);
});

it('host cancellation immediately terminates the worker and leaves the document unchanged', async () => {
  const root = mounted(fence('print(1)'));
  const original = root.innerHTML;
  const worker = new TestWorker();
  const controller = new AbortController();
  const promise = highlightCode(root, { signal: controller.signal, createWorker: () => worker.asWorker() });
  controller.abort();
  expect(worker.stopped).toBe(1);
  worker.reply(pythonHighlightReply(worker.sends[0]));
  await promise;
  expect(worker.stopped).toBe(1);
  expect(root.innerHTML).toBe(original);
});

it('leaves ongoing selection untouched', async () => {
  const root = mounted(fence('print(1)'));
  const worker = new TestWorker();
  const promise = highlightCode(root, { createWorker: () => worker.asWorker() });
  const range = document.createRange(); range.selectNodeContents(root.querySelector('code')!);
  document.getSelection()!.addRange(range);
  worker.reply(pythonHighlightReply(worker.sends[0]));
  await promise;
  expect(document.getSelection()!.toString()).toBe('print(1)\n');
  expect(colored(root)).toHaveLength(0);
});

it('uses the aggregate worker deadline even when each of several requests answers within its own limit', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  try {
    const root = mounted(Array.from({ length: 8 }, (_, i) => fence('print(' + i + ')')).join('\n\n'));
    const worker = new TestWorker();
    const promise = highlightCode(root, { createWorker: () => worker.asWorker() });
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(300);
      worker.reply(pythonHighlightReply(worker.sends[i]));
      await Promise.resolve();
    }
    expect(worker.sends).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(301);
    await promise;
    expect(worker.stopped).toBe(1);
    expect(worker.sends).toHaveLength(4);
    expect(root.querySelectorAll('pre code:has(span)')).toHaveLength(3);
  } finally { vi.useRealTimers(); }
});

it('keeps plain text when creating the worker fails or a message cannot be decoded', async () => {
  const root = mounted(fence('print(1)'));
  const original = root.innerHTML;
  await highlightCode(root, { createWorker: () => { throw new Error('blocked by browser policy'); } });
  expect(root.innerHTML).toBe(original);
  const worker = new TestWorker();
  const promise = highlightCode(root, { createWorker: () => worker.asWorker() });
  worker.dispatchEvent(new Event('messageerror'));
  await promise;
  expect(worker.stopped).toBe(1);
  expect(root.innerHTML).toBe(original);
});
