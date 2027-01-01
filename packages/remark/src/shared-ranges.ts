import { showRange, type InputRange } from './input-range.js';

type Ends = Pick<InputRange, 'lo' | 'hi'>;
/** `binary`: every control takes just 0 and 1, so the input can have a checkbox too. `line`: of the first control. */
type SharedRange = Ends & { binary: boolean; line: number | undefined };

/** What the number boxes and sliders of each input agree on. They edit one value and stay in sync, so they must have the same range. */
export function createSharedRanges() {
  const ranges = new Map<string, SharedRange>();
  return {
    /** The range of an input that has a number box or slider on the page. */
    get: (name: string): Readonly<SharedRange> | undefined => ranges.get(name),
    /** Why a control with this range can't join the earlier ones of its input. */
    conflict(name: string, range: Ends): string | undefined {
      const first = ranges.get(name);
      if (!first || (first.lo === range.lo && first.hi === range.hi)) return undefined;
      return `every control of ${name} must use the same range: ${showRange(first)}${first.line ? ` (line ${first.line})` : ''}, not ${showRange(range)}`;
    },
    /** Enters a control, once it is sure to be on the page. */
    add(name: string, { lo, hi }: Ends, binary: boolean, line: number | undefined): void {
      const first = ranges.get(name);
      if (!first) ranges.set(name, { lo, hi, binary, line });
      else if (!binary) first.binary = false;
    },
  };
}
export type SharedRanges = ReturnType<typeof createSharedRanges>;
