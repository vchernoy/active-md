import { round2 } from './rounding.js';

/**
 * A drawing is a list of primitives with numeric geometry, fixed class names and text that
 * is either a formatted number or a validated short name, so it can be serialized, checked and drawn after
 * sanitizing (server) or with DOM calls (runtime).
 */
export type Drawing = { box: [number, number]; shapes: Shape[] };

export type Shape = {
  tag: 'line' | 'rect' | 'circle' | 'polygon' | 'text';
  cls: string;
  a: Record<string, number>;
  points?: number[];
  text?: string;
  anchor?: 'start' | 'middle' | 'end';
};

const ATTRS: Record<Shape['tag'], readonly string[]> = {
  line: ['x1', 'y1', 'x2', 'y2'],
  rect: ['x', 'y', 'width', 'height'],
  circle: ['cx', 'cy', 'r'],
  polygon: [],
  text: ['x', 'y'],
};
const CLASS = /^active-[a-z0-9-]+( active-[a-z0-9-]+)*$/;
/**
 * Shape text: formatted numbers (in any locale, so any separators and direction marks) and names validated at
 * render. It is always escaped when drawn; this only bounds its length and keeps control characters out.
 */
const TEXT = /^[^\p{Cc}]{0,400}$/u;
const MAX_SHAPES = 600;

const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Checks a drawing parsed from JSON: known tags and attributes, finite numbers, fixed classes, safe text. */
export function isDrawing(value: unknown): value is Drawing {
  if (!value || typeof value !== 'object') return false;
  const d = value as Partial<Drawing>;
  if (!Array.isArray(d.box) || d.box.length !== 2 || !d.box.every(n => isNumber(n) && n > 0)) return false;
  return Array.isArray(d.shapes) && d.shapes.length <= MAX_SHAPES && d.shapes.every(isShape);
}

function isShape(value: unknown): value is Shape {
  const s = value as Shape | null;
  if (!s || typeof s !== 'object' || !Object.hasOwn(ATTRS, s.tag) || typeof s.cls !== 'string' || !CLASS.test(s.cls)) return false;
  if (!s.a || typeof s.a !== 'object') return false;
  if (!Object.entries(s.a).every(([name, n]) => ATTRS[s.tag].includes(name) && isNumber(n))) return false;
  if (s.tag === 'polygon') return Array.isArray(s.points) && s.points.length <= 16 && s.points.every(isNumber);
  if (s.tag === 'text') return typeof s.text === 'string' && TEXT.test(s.text) && ['start', 'middle', 'end'].includes(s.anchor ?? 'middle');
  return true;
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The SVG markup for the server render. Only call with a drawing that passed isDrawing. */
export function drawingSvg(d: Drawing, cls: string): string {
  const parts = d.shapes.map(s => {
    const attrs = Object.entries(s.a).map(([k, v]) => ` ${k}="${round2(v)}"`).join('');
    if (s.tag === 'polygon') return `<polygon class="${s.cls}" points="${s.points!.map(round2).join(' ')}"></polygon>`;
    if (s.tag === 'text') return `<text class="${s.cls}"${attrs} text-anchor="${s.anchor ?? 'middle'}">${escape(s.text!)}</text>`;
    return `<${s.tag} class="${s.cls}"${attrs}></${s.tag}>`;
  });
  return `<svg class="${cls}" viewBox="0 0 ${round2(d.box[0])} ${round2(d.box[1])}" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
