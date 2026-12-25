import { highlightCode } from '@vchernoy/active-runtime/highlight';
import '@vchernoy/active-runtime/highlight.css';

export function highlightView(doc: HTMLElement, signal: AbortSignal): Promise<void> {
  return highlightCode(doc, {
    signal,
    mode: 'viewport',
    createWorker: () => new Worker(new URL('./python-highlight-worker.ts', import.meta.url), { type: 'module' }),
  });
}
