type HighlightRequest = { id: number; source: string } | { id: 0; ready: true };
/** What the worker answered, still unchecked. */
export type HighlightReply = { segments: unknown; ready: unknown };

/** A running worker, asked one thing at a time. */
export type HighlightWorker = {
  /** Resolves to the reply, or to nothing after a failure, an abort or the deadline. */
  ask(payload: HighlightRequest, deadline: number, signal: AbortSignal): Promise<HighlightReply | undefined>;
  /** End the worker; only the first call does something. */
  end(): void;
};

function request(worker: Worker, payload: HighlightRequest, deadline: number, signal: AbortSignal): Promise<HighlightReply | undefined> {
  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout>;
    let settled = false;
    const finish = (result?: HighlightReply) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.removeEventListener('message', message);
      worker.removeEventListener('error', fail);
      worker.removeEventListener('messageerror', fail);
      signal.removeEventListener('abort', fail);
      resolve(result);
    };
    const message = (event: MessageEvent<unknown>) => {
      const data = event.data as { id?: unknown; segments?: unknown; ready?: unknown } | null;
      if (signal.aborted || performance.now() >= deadline) { finish(); return; }
      if (data?.id !== payload.id) return;
      finish({ segments: data.segments, ready: data.ready });
    };
    const fail = () => finish();
    if (signal.aborted || performance.now() >= deadline) { resolve(undefined); return; }
    worker.addEventListener('message', message);
    worker.addEventListener('error', fail);
    worker.addEventListener('messageerror', fail);
    signal.addEventListener('abort', fail, { once: true });
    timer = setTimeout(fail, Math.max(0, deadline - performance.now()));
    try { worker.postMessage(payload); } catch { fail(); }
  });
}

/** Throws what the host's factory throws, for example when the page's policy forbids workers. */
export function startWorker(createWorker: () => Worker): HighlightWorker {
  const worker = createWorker();
  let ended = false;
  return {
    ask: (payload, deadline, signal) => request(worker, payload, deadline, signal),
    end: () => {
      if (ended) return;
      ended = true;
      try { worker.terminate(); } catch { /* a failed host worker cannot color the document */ }
    },
  };
}
