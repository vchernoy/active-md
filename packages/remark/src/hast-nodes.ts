import type { Element, ElementContent, Properties, Text } from 'hast';
import type { Piece } from './pieces.js';

/** Short ways to write the markup of charts and controls. */
export const text = (value: string): Text => ({ type: 'text', value });

export const element = (tagName: string, properties: Properties, children: ElementContent[] = []): Element => ({ type: 'element', tagName, properties, children });

export const span = (className: string[], children: ElementContent[] | string, properties: Properties = {}): Element =>
  element('span', { className, ...properties }, typeof children === 'string' ? [text(children)] : children);

/** A neutral element from the code that the runtime shares. */
export const fromPiece = (piece: Piece | string): ElementContent =>
  (typeof piece === 'string' ? text(piece) : element(piece.tag, { ...piece.props }, piece.children?.map(fromPiece)));

/** What a chart's directive node renders as. */
export type FigureData = { hName: 'figure'; hProperties: Record<string, string | string[]>; hChildren: ElementContent[] };
