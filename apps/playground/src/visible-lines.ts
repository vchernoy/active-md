/**
 * Where a logical line starts, in CSS pixels from the top of the editor's content. Lines count from 0 here;
 * the number of lines gives the end of the last one.
 */
export type TopOf = (line: number) => number;

/** At most this many lines are drawn, however high the editor is. */
const MAX_VISIBLE_LINES = 500;

/** A logical line that can be seen: its number, counted from 1, and its place from the top of the visible part. */
export type VisibleLine = { number: number; top: number; height: number };

/**
 * The lines of a text of `count` lines that can be seen in an editor of this height, scrolled down by `scroll`.
 * `topOf` can be slow, so a binary search finds the first line, and only a few lines that can't be seen are measured.
 */
export function visibleLines(topOf: TopOf, count: number, scroll: number, height: number): VisibleLine[] {
  const bottom = scroll + height;
  let lo = 0, hi = count;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (topOf(mid) <= scroll) lo = mid;
    else hi = mid;
  }
  const lines: VisibleLine[] = [];
  for (let i = lo; i < Math.min(count, lo + MAX_VISIBLE_LINES); i++) {
    const top = topOf(i);
    if (top >= bottom) break;
    const next = topOf(i + 1);
    if (next > scroll) lines.push({ number: i + 1, top: top - scroll, height: next - top });
  }
  return lines;
}
