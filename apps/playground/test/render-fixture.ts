// jsdom has no Web Worker. These UI tests use the same worker entry and an
// asynchronous message boundary; browser tests exercise the actual Worker.
import { expect, vi } from 'vitest';
import { serveRender } from '@vchernoy/active-runtime/render/worker';

export function installRenderWorker(): void {
  vi.stubGlobal('Worker', class {
    onmessage?: (event: { data: unknown }) => void;
    private stopped = false;
    private readonly scope = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage: (data: unknown) => queueMicrotask(() => { if (!this.stopped) this.onmessage?.({ data }); }),
    };
    constructor() { serveRender(this.scope); }
    postMessage(data: unknown) {
      queueMicrotask(() => { if (!this.stopped) this.scope.onmessage?.({ data }); });
    }
    terminate() { this.stopped = true; }
  });
}

export async function waitForRender(): Promise<void> {
  await vi.waitFor(() => {
    if (document.body.dataset.mode === 'view') {
      expect(document.getElementById('render-state')!.textContent).toBe('');
      expect((document.getElementById('share-ai') as HTMLButtonElement).disabled).toBe(false);
    } else {
      expect(document.getElementById('problems-title')!.textContent).not.toBe('Checking…');
    }
  });
}
