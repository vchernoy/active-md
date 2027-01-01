/**
 * Decides when something drawn beside the editor is painted: in the next frame, and once for many causes in a row.
 * After a scroll the old picture stays until then. When the size of the editor or the window changes or a font has loaded,
 * lines can wrap elsewhere, so the old picture is wrong: `erase` runs at once. The result does the same for a cause
 * that only the caller knows, such as another text.
 */
export function schedulePaints(source: HTMLTextAreaElement, erase: () => void, paint: () => void): () => void {
  const document = source.ownerDocument;
  const view = document.defaultView!;
  let frame: number | undefined;
  const schedule = () => {
    if (frame !== undefined) return;
    const run = () => { frame = undefined; paint(); };
    frame = typeof view.requestAnimationFrame === 'function' ? view.requestAnimationFrame(run) : view.setTimeout(run, 16);
  };
  const repaint = () => { erase(); schedule(); };
  source.addEventListener('scroll', schedule, { passive: true });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(repaint).observe(source);
  view.addEventListener('resize', repaint);
  document.fonts?.addEventListener('loadingdone', repaint);
  return repaint;
}
