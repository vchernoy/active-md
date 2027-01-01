import type { Element, ElementContent, Properties, Text } from 'hast';

/** Short ways to write the markup of charts and controls. */
export const text = (value: string): Text => ({ type: 'text', value });

export const element = (tagName: string, properties: Properties, children: ElementContent[] = []): Element => ({ type: 'element', tagName, properties, children });

export const span = (className: string[], children: ElementContent[] | string, properties: Properties = {}): Element =>
  element('span', { className, ...properties }, typeof children === 'string' ? [text(children)] : children);

/** What a chart's directive node renders as. */
export type FigureData = { hName: 'figure'; hProperties: Record<string, string | string[]>; hChildren: ElementContent[] };
