// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { highlightCode } from '../src/highlight.js';
import { pythonHighlightReply } from '../src/highlight-worker.js';
import { CODE_HIGHLIGHT_LIMITS as LIMITS } from '@vchernoy/remark-active/highlight';
import { validHighlightSegments } from '../src/highlight-protocol.js';

type WorkerMessage = { id: number; source: string } | { id: 0; ready: true };

class TestWorker extends EventTarget {
  sends: { id: number; source: string }[] = [];
  stopped = 0;
  ready = 0;
  autoReady = true;
  postMessage(message: WorkerMessage) {
    if ('ready' in message) {
      this.ready++;
      if (this.autoReady) queueMicrotask(() => this.reply(pythonHighlightReply(message)));
    } else this.sends.push(message);
  }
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
  expect(pythonHighlightReply({ id: 0, ready: true })).toEqual({ id: 0, ready: true, segments: null });
  expect(pythonHighlightReply({ id: 0, ready: true, source })).toBeUndefined();
  expect(pythonHighlightReply({ id: 1, ready: true, source })).toBeUndefined();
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

class TestIntersectionObserver {
  static latest: TestIntersectionObserver;
  readonly observed = new Set<Element>();
  disconnected = false;
  constructor(private callback: IntersectionObserverCallback) { TestIntersectionObserver.latest = this; }
  observe(node: Element) { this.observed.add(node); }
  unobserve(node: Element) { this.observed.delete(node); }
  disconnect() { this.disconnected = true; this.observed.clear(); }
  show(...targets: Element[]) {
    const entries = [...this.observed].map(target => ({ target, isIntersecting: targets.includes(target) }) as IntersectionObserverEntry);
    this.callback(entries, this as unknown as IntersectionObserver);
  }
}

function longMount(n: number, text = (i: number) => 'print(' + i + ')') {
  const root = document.createElement('div');
  root.innerHTML = renderActive(Array.from({ length: n }, (_, i) => fence(text(i))).join('\n\n'), { highlightCode: 'viewport' }).html;
  document.body.append(root);
  return root;
}

async function withViewport(run: (setVisibility: (state: DocumentVisibilityState) => void) => Promise<void>) {
  vi.stubGlobal('IntersectionObserver', TestIntersectionObserver);
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  try { await run(state => { visibility.mockReturnValue(state); }); }
  finally { visibility.mockRestore(); vi.unstubAllGlobals(); vi.useRealTimers(); }
}

it('late visible fences can be colored, leaving early fences plain; reverse scrolling never repeats and abort disconnects', async () => {
  await withViewport(async () => {
    const root = longMount(140);
    const code = [...root.querySelectorAll('pre code')];
    const originals = code.map(e => e.textContent);
    const controller = new AbortController();
    const workers: TestWorker[] = [];
    const promise = highlightCode(root, { mode: 'viewport', signal: controller.signal, createWorker: () => {
      const worker = new TestWorker(); workers.push(worker); return worker.asWorker();
    } });
    const observer = TestIntersectionObserver.latest;
    expect(observer.observed.size).toBe(140);
    await vi.advanceTimersByTimeAsync(1000);
    expect(workers).toHaveLength(0);
    observer.show(code[139]!);
    await vi.advanceTimersByTimeAsync(120);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.sends).toEqual([{ id: 1, source: 'print(139)\n' }]);
    workers[0]!.reply(pythonHighlightReply(workers[0]!.sends[0]));
    await Promise.resolve();
    expect(code[139]!.querySelector('span')).not.toBeNull();
    expect(code[0]!.querySelector('span')).toBeNull();
    expect(workers[0]!.stopped).toBe(1);
    observer.show(code[0]!, code[139]!);
    await vi.advanceTimersByTimeAsync(120);
    expect(workers).toHaveLength(2);
    const range = document.createRange(); range.selectNodeContents(code[0]!);
    document.getSelection()!.addRange(range);
    workers[1]!.reply(pythonHighlightReply(workers[1]!.sends[0]));
    await Promise.resolve();
    expect(document.getSelection()!.toString()).toBe(originals[0]);
    expect(code[0]!.querySelector('span')).toBeNull();
    document.getSelection()!.removeAllRanges();
    observer.show(code[0]!, code[139]!);
    await vi.advanceTimersByTimeAsync(1000);
    expect(workers).toHaveLength(2);
    expect(code.map(e => e.textContent)).toEqual(originals);
    controller.abort();
    await promise;
    expect(observer.disconnected).toBe(true);
    expect(workers.every(w => w.stopped === 1)).toBe(true);
  });
});

it('rapid movement cancels an active offscreen request, never retries it, and stops while hidden', async () => {
  await withViewport(async setVisibility => {
    const root = longMount(20);
    const code = [...root.querySelectorAll('pre code')];
    const controller = new AbortController();
    const workers: TestWorker[] = [];
    const promise = highlightCode(root, { mode: 'viewport', signal: controller.signal, createWorker: () => {
      const worker = new TestWorker(); workers.push(worker); return worker.asWorker();
    } });
    const observer = TestIntersectionObserver.latest;
    for (const node of code.slice(0, 15)) observer.show(node);
    await vi.advanceTimersByTimeAsync(120);
    expect(workers[0]!.sends[0]!.source).toBe('print(14)\n');
    observer.show(code[19]!);
    expect(workers[0]!.stopped).toBe(1);
    workers[0]!.reply(pythonHighlightReply(workers[0]!.sends[0]));
    await vi.advanceTimersByTimeAsync(121);
    expect(workers[1]!.sends[0]!.source).toBe('print(19)\n');
    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(workers[1]!.stopped).toBe(1);
    observer.show(code[18]!);
    await vi.advanceTimersByTimeAsync(1000);
    expect(workers).toHaveLength(2);
    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(120);
    expect(workers[2]!.sends[0]!.source).toBe('print(18)\n');
    controller.abort();
    await promise;
    expect(observer.disconnected).toBe(true);
    expect(workers.every(w => w.stopped === 1)).toBe(true);
    expect(colored(root)).toHaveLength(0);
  });
});

it('limits a flood of visible candidates to at most 8 jobs per burst and 128 cumulative attempts', async () => {
  await withViewport(async () => {
    const root = longMount(200);
    const code = [...root.querySelectorAll('pre code')];
    const controller = new AbortController();
    let workers = 0, stopped = 0, sent = 0, active = 0, maxActive = 0;
    const promise = highlightCode(root, { mode: 'viewport', signal: controller.signal, createWorker: () => {
      workers++; active++; maxActive = Math.max(maxActive, active);
      const worker = new TestWorker();
      worker.postMessage = m => { if ('ready' in m) { queueMicrotask(() => worker.reply(pythonHighlightReply(m))); return; } sent++; worker.sends.push(m); queueMicrotask(() => worker.reply(pythonHighlightReply(m))); };
      worker.terminate = () => { expect(worker.sends.length).toBeLessThanOrEqual(8); active--; stopped++; };
      return worker.asWorker();
    } });
    TestIntersectionObserver.latest.show(...code);
    await vi.advanceTimersByTimeAsync(5000);
    await promise;
    expect(sent).toBe(128);
    expect(workers).toBe(16);
    expect(stopped).toBe(workers);
    expect(maxActive).toBe(1);
    expect(root.querySelectorAll('pre code:has(span)')).toHaveLength(128);
    expect(TestIntersectionObserver.latest.disconnected).toBe(true);
  });
});

it.each([
  { name: 'DOM nodes', source: Array.from({ length: 5 }, () => 'x'.repeat(100)).join('\n'), dense: true, expected: 9 },
  { name: 'attempted bytes', source: Array.from({ length: 10 }, () => 'x'.repeat(190)).join('\n'), dense: false, expected: 34 },
])('bounds cumulative $name independently from candidate count', async ({ source, dense, expected }) => {
  await withViewport(async () => {
    const root = longMount(50, () => source);
    const code = [...root.querySelectorAll('pre code')];
    const controller = new AbortController();
    let sent = 0, stopped = 0, workers = 0;
    const promise = highlightCode(root, { mode: 'viewport', signal: controller.signal, createWorker: () => {
      workers++;
      const worker = new TestWorker();
      worker.postMessage = m => {
        if ('ready' in m) { queueMicrotask(() => worker.reply(pythonHighlightReply(m))); return; }
        sent++;
        worker.sends.push(m);
        const segments = dense ? Array.from(m.source, char => ['keyword', char]) : [[null, m.source]];
        queueMicrotask(() => worker.reply({ id: m.id, segments }));
      };
      worker.terminate = () => {
        expect(worker.sends.reduce((n, m) => n + m.source.length, 0)).toBeLessThanOrEqual(8192);
        stopped++;
      };
      return worker.asWorker();
    } });
    TestIntersectionObserver.latest.show(...code);
    await vi.advanceTimersByTimeAsync(5000);
    await promise;
    expect(sent).toBe(expected);
    expect(stopped).toBe(workers);
    expect(TestIntersectionObserver.latest.disconnected).toBe(true);
    expect(code.map(node => node.textContent)).toEqual(code.map(() => source + '\n'));
    expect(root.querySelectorAll('code span').length * 2).toBeLessThanOrEqual(8192);
    if (dense) expect(root.querySelectorAll('code:has(span)')).toHaveLength(8);
  });
});

it('allows bounded cold initialization beyond the source deadline, then gives the source its unchanged own deadline', async () => {
  await withViewport(async () => {
    const root = longMount(11);
    const code = [...root.querySelectorAll('pre code')];
    const controller = new AbortController();
    const worker = new TestWorker(); worker.autoReady = false;
    const promise = highlightCode(root, { mode: 'viewport', signal: controller.signal, createWorker: () => worker.asWorker() });
    TestIntersectionObserver.latest.show(code[10]!);
    await vi.advanceTimersByTimeAsync(120);
    expect(worker.ready).toBe(1);
    expect(worker.sends).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(worker.stopped).toBe(0); // old 350 ms source-vs-startup deadline would have expired
    worker.reply(pythonHighlightReply({ id: 0, ready: true }));
    await Promise.resolve();
    expect(worker.sends).toEqual([{ id: 1, source: 'print(10)\n' }]);
    await vi.advanceTimersByTimeAsync(300);
    worker.reply(pythonHighlightReply(worker.sends[0]));
    await Promise.resolve();
    expect(code[10]!.querySelector('span')).not.toBeNull();
    expect(worker.stopped).toBe(1);
    controller.abort(); await promise;
  });
});

it.each([false, true])('ends the viewport revision on stalled readiness or stalled source (ready=%s)', async ready => {
  await withViewport(async () => {
    const root = longMount(11);
    const code = [...root.querySelectorAll('pre code')];
    const controller = new AbortController();
    const worker = new TestWorker(); worker.autoReady = false;
    let workers = 0;
    const promise = highlightCode(root, { mode: 'viewport', signal: controller.signal, createWorker: () => { workers++; return worker.asWorker(); } });
    const observer = TestIntersectionObserver.latest;
    observer.show(code[0]!, code[1]!);
    await vi.advanceTimersByTimeAsync(120);
    expect(worker.sends).toHaveLength(0);
    if (ready) {
      await vi.advanceTimersByTimeAsync(400);
      worker.reply(pythonHighlightReply({ id: 0, ready: true }));
      await Promise.resolve();
      expect(worker.sends).toHaveLength(1);
      // A repeated control reply isn't a source reply and cannot extend the 350 ms deadline.
      await vi.advanceTimersByTimeAsync(349);
      worker.reply({ id: 0, ready: true, segments: null });
      expect(worker.stopped).toBe(0);
      await vi.advanceTimersByTimeAsync(2);
    } else await vi.advanceTimersByTimeAsync(601);
    await promise;
    expect(worker.stopped).toBe(1);
    expect(observer.disconnected).toBe(true);
    expect(worker.sends).toHaveLength(ready ? 1 : 0);
    observer.show(code[10]!);
    await vi.advanceTimersByTimeAsync(1000);
    expect(workers).toBe(1);
    expect(colored(root)).toHaveLength(0);
  });
});

it('cancels a cold worker when its demand leaves or the tab hides, ignores late readiness and checks selection on source reply', async () => {
  await withViewport(async setVisibility => {
    const root = longMount(11);
    const code = [...root.querySelectorAll('pre code')];
    const controller = new AbortController();
    const workers: TestWorker[] = [];
    const promise = highlightCode(root, { mode: 'viewport', signal: controller.signal, createWorker: () => {
      const worker = new TestWorker(); worker.autoReady = false; workers.push(worker); return worker.asWorker();
    } });
    const observer = TestIntersectionObserver.latest;
    observer.show(code[0]!); await vi.advanceTimersByTimeAsync(120);
    expect(workers[0]!.ready).toBe(1);
    observer.show(code[10]!);
    expect(workers[0]!.stopped).toBe(1);
    workers[0]!.reply({ id: 0, ready: true, segments: null });
    await vi.advanceTimersByTimeAsync(121);
    expect(workers[0]!.sends).toHaveLength(0);
    expect(workers[1]!.ready).toBe(1);
    setVisibility('hidden'); document.dispatchEvent(new Event('visibilitychange'));
    expect(workers[1]!.stopped).toBe(1);
    workers[1]!.reply({ id: 0, ready: true, segments: null });
    await vi.advanceTimersByTimeAsync(1000);
    expect(workers[1]!.sends).toHaveLength(0);
    expect(workers).toHaveLength(2);
    setVisibility('visible'); document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(120);
    const third = workers[2]!;
    expect(third.ready).toBe(1);
    third.reply({ id: 0, ready: true, segments: null });
    await Promise.resolve();
    expect(third.sends).toEqual([{ id: 1, source: 'print(10)\n' }]);
    const range = document.createRange(); range.selectNodeContents(code[10]!); document.getSelection()!.addRange(range);
    third.reply(pythonHighlightReply(third.sends[0]));
    await Promise.resolve();
    expect(document.getSelection()!.toString()).toBe('print(10)\n');
    expect(colored(root)).toHaveLength(0);
    controller.abort(); await promise;
    expect(observer.disconnected).toBe(true);
    expect(workers.every(w => w.stopped === 1)).toBe(true);
  });
});

it('takes a document of 8 blocks at once, and a longer one as it is read', async () => {
  await withViewport(async () => {
    for (const [blocks, eager] of [[8, true], [9, false]] as const) {
      const worker = new TestWorker(), controller = new AbortController();
      const pass = highlightCode(longMount(blocks), { mode: 'viewport', signal: controller.signal, createWorker: () => worker.asWorker() });
      expect(worker.sends.length > 0).toBe(eager);
      controller.abort();
      await pass;
    }
  });
});

it('does nothing for a host that has aborted before', async () => {
  const createWorker = vi.fn();
  await highlightCode(mounted(fence('a')), { createWorker, signal: AbortSignal.abort() });
  expect(createWorker).not.toHaveBeenCalled();
});

it('keeps a later pass cancelable after the end of the one that it replaced', async () => {
  const root = mounted(fence('print(1)')), workers: TestWorker[] = [];
  const pass = () => highlightCode(root, { createWorker: () => { const worker = new TestWorker(); workers.push(worker); return worker.asWorker(); } });
  const first = pass(), second = pass();
  await first;
  const third = pass();
  expect(workers.map(worker => worker.stopped)).toEqual([1, 1, 0]);
  workers[2]!.reply(pythonHighlightReply(workers[2]!.sends[0]));
  await Promise.all([second, third]);
  expect(colored(root)).not.toHaveLength(0);
});
