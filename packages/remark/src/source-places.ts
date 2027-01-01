/** A line and a column of the source, both counted from 1. */
export type SourcePlace = { line: number; column: number };

/** For one source text: where an offset in it is. The lines are found once, so each offset takes only a binary search. */
export function createSourcePlaces(source: string): (offset: number) => SourcePlace {
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1);
  return offset => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= offset) lo = mid; else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - lineStarts[lo]! + 1 };
  };
}
