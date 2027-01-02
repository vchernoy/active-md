import { formatNumber, type Format } from '@vchernoy/calc';

export type ShapeKind = 'triangle' | 'rect' | 'circle';
/** The sizes an author gives, and the names of what the drawing labels. */
export const SHAPE_ARGS: Record<ShapeKind, readonly string[]> = { triangle: ['a', 'b', 'angle'], rect: ['width', 'height'], circle: ['r'] };
export const SHAPE_NAMES: Record<ShapeKind, readonly string[]> = { triangle: ['a', 'b', 'c'], rect: ['width', 'height'], circle: ['r'] };
/** A side or radius name drawn in the SVG: short and plain. */
export const SHAPE_LABEL = /^[A-Za-z0-9 ]{1,8}$/;

/** Checks the computed sizes: a message, or undefined when the shape can be drawn. */
export function shapeProblem(kind: ShapeKind, args: readonly number[]): string | undefined {
  const names = SHAPE_ARGS[kind];
  for (const [i, v] of args.entries()) {
    if (!Number.isFinite(v)) return `${names[i]} must be a finite number`;
    if (kind === 'triangle' && i === 2) { if (!(v > 0 && v < 180)) return `angle must be between 0 and 180 degrees (got ${v})`; continue; }
    if (!(v > 0)) return `${names[i]} must be greater than 0 (got ${v})`;
  }
  return undefined;
}

/** The third side of a triangle from two sides and the angle between them (degrees). */
export function thirdSide(a: number, b: number, angle: number): number {
  const m = Math.max(a, b);
  const x = a / m;
  const y = b / m;
  return m * Math.sqrt(Math.max(0, x * x + y * y - 2 * x * y * Math.cos((angle * Math.PI) / 180)));
}

/** The text line under a shape: "a = 3, b = 4, c = 5, angle 90°". */
export function shapeText(kind: ShapeKind, args: readonly number[], names: readonly string[], format: Format, locale?: string): string {
  const f = (v: number) => formatNumber(v, format, locale);
  if (kind === 'triangle') {
    const [a, b, angle] = args as [number, number, number];
    return `${names[0]} = ${f(a)}, ${names[1]} = ${f(b)}, ${names[2]} = ${f(thirdSide(a, b, angle))}, angle ${f(angle)}°`;
  }
  return SHAPE_ARGS[kind].map((_, i) => `${names[i]} = ${f(args[i]!)}`).join(', ');
}
