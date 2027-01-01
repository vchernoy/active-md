/**
 * Flowcharts and vertical columns scroll sideways inside themselves (#372). Chrome and Firefox let the keyboard reach
 * a scroller that overflows; Safari doesn't, so while one overflows it gets tabindex=0, and loses it when it fits, as
 * those browsers do: a chart that fits adds no tab stop. A flow's scroller has no name of its own, so it gets one; the
 * column list keeps its "Bar chart: …" name. Returns the cleanup that restores the markup.
 */
export function watchScrollers(doc: HTMLElement): () => void {
  const scrollers = [...doc.querySelectorAll<HTMLElement>('.active-flow-scroll, .active-bars-up > .active-bars-list, .active-line > .active-line-data')];
  if (!scrollers.length || typeof ResizeObserver === 'undefined') return () => {};
  const flow = (el: HTMLElement) => el.classList.contains('active-flow-scroll');
  // A line chart's data table scrolls only while "Show data" is open; closed, it is a 1px box for screen readers
  // and must not be a tab stop (#382 review). Opening it resizes it, which runs update.
  const closed = (el: HTMLElement) => el.classList.contains('active-line-data') && !el.parentElement?.querySelector<HTMLDetailsElement>(':scope > .active-line-toggle')?.open;
  // Flowcharts and data tables are named after their chart while they are tab stops; vertical columns are a list.
  const named = (el: HTMLElement) => flow(el) || el.classList.contains('active-line-data');
  const clear = (el: HTMLElement) => {
    el.removeAttribute('tabindex');
    if (named(el)) { el.removeAttribute('role'); el.removeAttribute('aria-label'); }
  };
  const update = () => {
    for (const el of scrollers) {
      if (closed(el) || !(el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)) { clear(el); continue; }
      el.tabIndex = 0;
      if (named(el)) {
        // Name it after its chart, so several flowcharts on a page are told apart (#374 review).
        const title = el.closest('figure')?.querySelector('figcaption')?.textContent?.trim();
        const what = flow(el) ? 'Scrollable flowchart' : 'Scrollable data';
        el.setAttribute('role', 'group');
        el.setAttribute('aria-label', title ? `${what}: ${title}` : what);
      }
    }
  };
  // The scroller's own size, and its content's: a column hidden by show=, a label's text or a font changes the width.
  const resize = new ResizeObserver(update);
  for (const el of scrollers) {
    resize.observe(el);
    for (const child of el.children) resize.observe(child);
  }
  // Live chart titles can change without resizing the table or its box (#392). Observe only captions,
  // so updating the scroll group's attributes cannot trigger this observer again.
  const titles = new MutationObserver(update);
  for (const el of scrollers) {
    if (!named(el)) continue;
    const caption = el.closest('figure')?.querySelector('figcaption');
    if (caption?.querySelector('[data-active-value]')) titles.observe(caption, { childList: true, characterData: true, subtree: true });
  }
  update();
  return () => {
    resize.disconnect();
    titles.disconnect();
    for (const el of scrollers) clear(el);
  };
}
