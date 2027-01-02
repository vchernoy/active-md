/**
 * A neutral element: tag, hast-style property names (`className`, `dataActiveColor`, `ariaHidden`)
 * and children. The plugin turns it into hast, the runtime into DOM nodes, so both produce the same HTML.
 */
export type Piece = { tag: string; props?: Record<string, string | string[] | true>; children?: (Piece | string)[] };

/** The HTML attribute name of a hast-style property name. */
export function attributeName(prop: string): string {
  if (prop === 'className') return 'class';
  if (prop === 'tabIndex') return 'tabindex';
  return /^(data|aria)[A-Z]/.test(prop) ? prop.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`) : prop.toLowerCase();
}

/** A `<span>` with these classes and children, or one text. */
export const span = (className: string[], children: (Piece | string)[] | string, extra: Record<string, string | true> = {}): Piece =>
  ({ tag: 'span', props: { className, ...extra }, children: typeof children === 'string' ? [children] : children });

/** An SVG element: tag, attributes in order (exact SVG names) and children. Built only from numbers and fixed class names. */
export type SvgPiece = { tag: string; attrs: [string, string][]; children?: SvgPiece[] };

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The SVG markup of a drawing, for the server render (inserted after sanitizing). */
export function svgMarkup(p: SvgPiece): string {
  return `<${p.tag}${p.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('')}>${(p.children ?? []).map(svgMarkup).join('')}</${p.tag}>`;
}
