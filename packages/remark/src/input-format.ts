import { formatNumber, parseFormat, type Format } from '@vchernoy/calc';

/** format= of a number box (#190), which makes it a text box that groups digits. `text`: the value it starts with. */
export type BoxFormat = { spec: string; kind: Format['kind']; text: string };

/** Reads the format of a number box, or gives a message: the box must be able to show every value it can hold. */
export function readBoxFormat(spec: string, name: string, start: number, step: number | undefined, locale: string | undefined): BoxFormat | string {
  const format = parseFormat(spec);
  if (typeof format === 'string') return format;
  const digits = format.kind === 'fixed' ? format.digits : 0;
  if (step !== undefined && decimals(step) > digits) return `step ${step} needs more decimals than format=${spec} shows`;
  if (decimals(start) > digits) return `${name} starts at ${start}, which format=${spec} can't show exactly`;
  return { spec, kind: format.kind, text: formatNumber(start, format, locale) };
}

/** How many decimals it takes to write a number exactly. Small and large ones have an exponent: 1.5e-7, 1.5e+21. */
function decimals(value: number): number {
  const [digits = '', exponent = '0'] = String(value).split('e');
  return Math.max(0, (digits.split('.')[1] ?? '').length - Number(exponent));
}
