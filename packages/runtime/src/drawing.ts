import { barRect, pieShapes, zeroLine, type BarDirection } from '@vchernoy/remark-active/chart';
import { attributeName, type Piece, type SvgPiece } from '@vchernoy/remark-active/generator';
import type { Drawing } from '@vchernoy/remark-active/visuals';

export const SVG = 'http://www.w3.org/2000/svg';

/** Redraw a pie with DOM calls only (no markup strings): slices from the shared geometry, nothing when empty. */
export function drawPie(box: HTMLElement, shares: readonly number[], colors: readonly number[]): void {
  const svg = box.ownerDocument.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'active-pie-svg');
  svg.setAttribute('viewBox', '-1 -1 2 2');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const shape of pieShapes(shares, colors)) {
    const el = box.ownerDocument.createElementNS(SVG, shape.full ? 'circle' : 'path');
    el.setAttribute('class', `active-chart-slice active-chart-c${shape.color}`);
    if (shape.full) el.setAttribute('r', '1');
    else el.setAttribute('d', shape.d!);
    svg.append(el);
  }
  box.replaceChildren(...(shares.length ? [svg] : []));
}

/** Draw a number line or shape (#167, #171) with DOM calls only; nothing when there is no drawing. */
export function drawDrawing(box: HTMLElement, drawing: Drawing | undefined, cls: string): void {
  if (!drawing) { box.replaceChildren(); return; }
  const doc = box.ownerDocument;
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', cls);
  svg.setAttribute('viewBox', `0 0 ${drawing.box[0]} ${drawing.box[1]}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const s of drawing.shapes) {
    const el = doc.createElementNS(SVG, s.tag);
    el.setAttribute('class', s.cls);
    for (const [k, v] of Object.entries(s.a)) el.setAttribute(k, String(Math.round(v * 100) / 100));
    if (s.points) el.setAttribute('points', s.points.map(n => Math.round(n * 100) / 100).join(' '));
    if (s.tag === 'text') { el.setAttribute('text-anchor', s.anchor ?? 'middle'); el.textContent = s.text ?? ''; }
    svg.append(el);
  }
  box.replaceChildren(svg);
}

/** Redraw one bar's row with DOM calls only, from its segments (one for a plain bar); an empty row when there is nothing to draw. */
export function drawBar(track: HTMLElement, parts: readonly { x: number; width: number; color: number }[] | undefined, zero: number | undefined, direction: BarDirection, segments = false): void {
  if (!parts) { track.replaceChildren(); return; }
  const doc = track.ownerDocument;
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'active-bar-svg');
  svg.setAttribute('viewBox', '0 0 1 1');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const part of parts) {
    if (!(part.width > 0)) continue;
    const rect = doc.createElementNS(SVG, 'rect');
    rect.setAttribute('class', `active-chart-bar${segments ? ' active-chart-segment' : ''} active-chart-c${part.color}`);
    const r = barRect(part, direction);
    for (const [name, value] of [['x', r.x], ['y', r.y], ['width', r.width], ['height', r.height]] as const) rect.setAttribute(name, String(value));
    svg.append(rect);
  }
  if (zero !== undefined) {
    const line = doc.createElementNS(SVG, 'line');
    line.setAttribute('class', 'active-bar-zero');
    const z = zeroLine(zero, direction);
    for (const [name, value] of [['x1', z.x1], ['x2', z.x2], ['y1', z.y1], ['y2', z.y2]] as const) line.setAttribute(name, String(value));
    svg.append(line);
  }
  track.replaceChildren(svg);
}

/** A neutral element from the shared generator code (#365), as DOM nodes: the same HTML the server renders. */
export function fromPiece(doc: Document, piece: Piece | string): Node {
  if (typeof piece === 'string') return doc.createTextNode(piece);
  const el = doc.createElement(piece.tag);
  for (const [prop, value] of Object.entries(piece.props ?? {})) el.setAttribute(attributeName(prop), value === true ? '' : Array.isArray(value) ? value.join(' ') : value);
  for (const child of piece.children ?? []) el.append(fromPiece(doc, child));
  return el;
}

/** An SVG drawing from the shared generator code (#365), as SVG DOM nodes: the same markup the server inserts. */
export function fromSvgPiece(doc: Document, piece: SvgPiece): Element {
  const el = doc.createElementNS(SVG, piece.tag);
  for (const [name, value] of piece.attrs) el.setAttribute(name, value);
  for (const child of piece.children ?? []) el.append(fromSvgPiece(doc, child));
  return el;
}
