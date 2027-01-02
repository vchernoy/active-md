import { axisFormat, formatNumber, type Format } from '@vchernoy/calc';
import type { Drawing, Shape } from './drawing.js';

export const MAX_MARKS = 24;
/** Ticks and marks in one document, all number lines together (#355): each is a few SVG elements and a list item. */
export const MAX_NUMBERLINE_ITEMS = 2000;
export type Mark = { kind: 'point'; value: number; color: number } | { kind: 'range'; from: number; to: number; color: number };

/* Where the axis is in the drawing. */
const LEFT = 5;
const WIDTH = 90;
const AXIS = 4;

/** The numbers at the ends of the line, and where a number is on it: outside them, at the nearest end. */
type Axis = { min: number; max: number; at: (v: number) => number };

/** A number line 100 wide: the axis, ticks with formatted numbers, ranges as bands and points as dots. */
export function numberLine(min: number, max: number, ticks: readonly number[], marks: readonly Mark[], format: Format, locale?: string): Drawing {
  const axis: Axis = { min, max, at: v => LEFT + (WIDTH * (Math.min(Math.max(v, min), max) - min)) / (max - min) };
  const tickFormat = axisFormat(format, ticks);
  return { box: [100, 11], shapes: [
    { tag: 'line', cls: 'active-numberline-axis', a: { x1: LEFT, y1: AXIS, x2: LEFT + WIDTH, y2: AXIS } },
    ...ticks.flatMap(t => tickShapes(axis.at(t), formatNumber(t, tickFormat, locale))),
    // The points last, so that no range covers them.
    ...marks.flatMap(m => (m.kind === 'range' ? [rangeShape(m, axis)] : [])),
    ...marks.flatMap(m => (m.kind === 'point' ? [pointShape(m, axis)] : [])),
  ] };
}

const tickShapes = (x: number, text: string): Shape[] => [
  { tag: 'line', cls: 'active-numberline-tick', a: { x1: x, y1: AXIS - 1.5, x2: x, y2: AXIS + 1.5 } },
  { tag: 'text', cls: 'active-numberline-number', a: { x, y: AXIS + 5.5 }, text, anchor: 'middle' },
];

/** `outside`: some of the mark is beyond an end of the line, which shows. */
const markClass = ({ kind, color }: Mark, outside: boolean) => `active-numberline-${kind} active-chart-c${color}${outside ? ' active-numberline-outside' : ''}`;

function rangeShape(mark: Mark & { kind: 'range' }, { min, max, at }: Axis): Shape {
  const lo = Math.min(mark.from, mark.to);
  const hi = Math.max(mark.from, mark.to);
  return { tag: 'rect', cls: markClass(mark, lo < min || hi > max), a: { x: at(lo), y: AXIS - 1.2, width: Math.max(at(hi) - at(lo), 0.4), height: 2.4 } };
}

function pointShape(mark: Mark & { kind: 'point' }, { min, max, at }: Axis): Shape {
  return { tag: 'circle', cls: markClass(mark, mark.value < min || mark.value > max), a: { cx: at(mark.value), cy: AXIS, r: 1.6 } };
}
