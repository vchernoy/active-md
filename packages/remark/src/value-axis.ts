import { axisFormat, formatNumber, type Format } from '@vchernoy/calc';
import { lineScale, type LineScale } from './line-scale.js';

/**
 * The smallest tick step a format can tell apart (1 for int, 0.01 for fixed:2 …), so two ticks never show the same
 * text. `auto` and `plain` show at most six decimals (#383). `compact:N` shows N significant digits, so its floor
 * follows the size of the largest number on the axis (`magnitude`): for 12,345 with compact (2 digits), 1,000.
 */
export function stepFloor(format: Format, magnitude = 0): number {
  if (format.kind === 'int') return 1;
  if (format.kind === 'fixed' || format.kind === 'pct') return 10 ** -format.digits;
  if (format.kind === 'percent') return 10 ** -(format.digits + 2);
  if (format.kind === 'plain' && format.digits !== undefined) return 10 ** -format.digits;
  if (format.kind === 'compact') return magnitude > 0 && Number.isFinite(magnitude) ? 10 ** (Math.floor(Math.log10(magnitude)) - format.digits + 1) : 0;
  return 1e-6;
}

/** The step floor of a line chart's value axis: the format's, for the largest of the values and the fixed ends. */
export function scaleFloor(format: Format | string, values: readonly number[], min?: number, max?: number): number {
  // A format that doesn't parse (only in hand-edited markup) is formatted as auto by the runtime, so its floor is auto's.
  if (typeof format === 'string') return stepFloor({ kind: 'auto' });
  const magnitude = [...values, min ?? 0, max ?? 0].reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return stepFloor(format, magnitude);
}

/**
 * A line chart's value axis for a format: lineScale with the format's step floor. Rounding the ends out can reach a
 * larger number than any value (min=9950 and 9960 give a top tick of 10,050), and compact shows its N significant
 * digits of that larger number, so the floor is taken again from the scale's own ends until it holds (#387 review).
 * The server, the sanitized SVG and the runtime all use this, so they draw the same scale.
 */
export function formatScale(values: readonly number[], format: Format | string, min?: number, max?: number): LineScale {
  let floor = scaleFloor(format, values, min, max);
  let scale = lineScale(values, min, max, floor);
  for (let i = 0; i < 3; i++) {
    const wider = scaleFloor(format, [scale.lo, scale.hi], min, max);
    if (!(wider > floor)) break;
    floor = wider;
    scale = lineScale(values, min, max, floor);
  }
  return scale;
}

/**
 * The value axis labels for a scale's ticks. Ticks a format can't tell apart happen only when both ends are fixed closer
 * together than the format shows (`min=9950 max=10050 format=compact` reads 10K twice); the author chose both numbers,
 * so the labels then get more precision, the least that tells every label apart, up to 15 digits: more significant
 * digits for compact (10K and 10K become 9.95K and 10.1K), more decimals for the others (int becomes fixed:1 …,
 * auto fixed:7 …). Labels that are already distinct keep the format as is (#391). An axis never mixes compact's
 * words with scientific notation (#408).
 */
export function scaleLabels(ticks: readonly number[], spec: Format, locale: string | undefined): string[] {
  const format = axisFormat(spec, ticks);
  const texts = (f: Format) => ticks.map(v => formatNumber(v, f, locale));
  const distinct = (t: string[]) => new Set(t).size === t.length;
  let labels = texts(format);
  if (distinct(labels)) return labels;
  const [from, more]: [number, (n: number) => Format] =
    format.kind === 'compact' ? [format.digits + 1, digits => axisFormat({ kind: 'compact', digits }, ticks)]
    : format.kind === 'fixed' || format.kind === 'percent' || format.kind === 'pct' ? [format.digits + 1, digits => ({ kind: format.kind, digits })]
    : format.kind === 'plain' ? [format.digits === undefined ? 7 : format.digits + 1, digits => ({ kind: 'plain', digits })]
    : format.kind === 'int' ? [1, digits => ({ kind: 'fixed', digits })]
    : [7, digits => ({ kind: 'fixed', digits })];
  for (let digits = from; digits <= 15; digits++) {
    labels = texts(more(digits));
    if (distinct(labels)) break;
  }
  return labels;
}
