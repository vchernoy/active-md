import type katex from 'katex';
import { renderKatex, type MathOutput } from '@vchernoy/remark-active/tex';

export type Katex = Pick<typeof katex, 'renderToString'>;

/** Renders formulas one after another, once KaTeX is loaded. It is loaded only when a formula's values change. */
export type MathQueue = {
  render(el: HTMLElement, source: string, display: boolean): void;
  /** Resolves after everything asked for so far. */
  settled(): Promise<void>;
  /** Leave the page alone from now on. */
  stop(): void;
};

export function createMathQueue(load: (() => Promise<Katex>) | undefined, output: MathOutput | undefined): MathQueue {
  let pending: Promise<void> = Promise.resolve();
  let stopped = false;
  let katexPromise: Promise<Katex> | undefined;
  const loadKatex = () => (katexPromise ??= (load ?? (async () => (await import('katex')).default))());
  return {
    render: (el, source, display) => {
      pending = pending.then(async () => {
        const k = await loadKatex();
        // A destroyed mount must not touch the page (a newer mount may own these elements now).
        // Detached roots still update: the host may insert the document later.
        if (!stopped && !el.closest('[data-active-when][hidden]')) el.innerHTML = renderKatex(k, source, display, output);
      }).catch(() => { /* keep the last rendering if KaTeX can't load */ });
    },
    settled: () => pending,
    stop: () => { stopped = true; },
  };
}
