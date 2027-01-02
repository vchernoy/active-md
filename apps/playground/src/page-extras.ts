import { watchMathScroll } from './math-scroll';

/**
 * What the Playground adds to a mounted page: a hint at formulas that scroll and, if `colorCode`, colors in Python code.
 * The result ends both before the page is replaced or hidden.
 */
export function startPageExtras(doc: HTMLElement, mathHint: HTMLElement, colorCode: boolean): () => void {
  const stopMathScroll = watchMathScroll(doc, mathHint);
  const stopColors = colorCode ? colorPython(doc) : undefined;
  return () => {
    stopColors?.();
    stopMathScroll();
  };
}

/**
 * Neither the optional helper, style sheet nor grammar worker is loaded when there is no eligible fence.
 * The result cancels even while the helper import is pending.
 */
function colorPython(doc: HTMLElement): (() => void) | undefined {
  if (!doc.querySelector('pre > code[data-active-highlight="python"]')) return undefined;
  const controller = new AbortController();
  void import('./highlight').then(module => {
    if (!controller.signal.aborted) return module.highlightView(doc, controller.signal);
  }).catch(() => { /* unsupported CSP/offline/failed load: keep the literal code */ });
  return () => controller.abort();
}
