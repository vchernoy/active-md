import type { ElementContent } from 'hast';
import { NOTHING_SHOWN } from './chart-values.js';
import { element, text, type FigureData } from './hast-nodes.js';

/** What plain and stacked bars each draw in their own way: the rows, and what the figure around them needs to know. */
export type BarsBody = {
  /** Attributes of the figure. The values are for the server's SVG (added after sanitizing); the runtime recomputes them. */
  properties: Record<string, string>;
  rows: ElementContent[];
  /** The legend of stacked bars. */
  key?: ElementContent;
  /** Whether a bar or segment has show=, so that the whole chart can become empty (#372). */
  conditional: boolean;
  /** Whether every bar is hidden now. */
  empty: boolean;
};

/** The figure of a written bar chart. The list is its text alternative; each row's SVG is added after sanitizing. */
export function barsFigure(title: string, caption: ElementContent, options: Record<string, string | string[]>, { properties, rows, key, conditional, empty }: BarsBody): FigureData {
  return {
    hName: 'figure',
    hProperties: { ...options, ...properties },
    hChildren: [
      caption,
      // role=list: WebKit drops list semantics (and with them this name) from lists styled without bullets.
      element('ul', { className: ['active-chart-legend', 'active-bars-list'], role: 'list', ariaLabel: `Bar chart: ${title}`, ...(empty ? { hidden: true } : {}) }, rows),
      ...(key ? [key] : []),
      // With show= every bar can be hidden (#372): the list is hidden then, and this status says so. Without show= there is none.
      ...(conditional ? [element('p', { className: ['active-chart-status'], hidden: !empty }, [text(empty ? NOTHING_SHOWN : '')])] : []),
    ],
  };
}
