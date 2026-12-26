// jsdom has no Web Worker. These UI tests use the same renderer job and an
// asynchronous message boundary; browser tests exercise the actual Worker.
import { expect, vi } from 'vitest';
import { renderJob } from '../src/render-job';
import type { RenderRequest } from '../src/render-protocol';

export function installRenderWorker(): void {
  vi.stubGlobal('Worker', class {
    onmessage?: (event: { data: unknown }) => void;
    private stopped = false;
    constructor() { queueMicrotask(() => this.deliver({ kind: 'ready' })); }
    private deliver(data: unknown) { if (!this.stopped) this.onmessage?.({ data }); }
    postMessage(request: RenderRequest) {
      queueMicrotask(() => { if (!this.stopped) this.deliver({ id: request.id, ...renderJob(request) }); });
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
