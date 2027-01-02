import type { ElementContent } from 'hast';
import { element, text, type FigureData } from './hast-nodes.js';

/** What the figure shows of the slices. */
export type PieBody = {
  /** The part of the pie that each slice takes; undefined when there is no pie to draw. */
  shares: readonly number[] | undefined;
  colors: readonly number[];
  /** The legend. */
  rows: ElementContent[];
  /** Why there is no pie, if nothing is wrong. */
  status: string;
};

/** The figure of a pie. The legend is its text alternative; the SVG is added after sanitizing, from numbers only. */
export function pieFigure(title: string, caption: ElementContent, options: Record<string, string | string[]>, { shares, colors, rows, status }: PieBody): FigureData {
  return {
    hName: 'figure',
    hProperties: {
      ...options,
      // Shares for the server-rendered SVG (added after sanitizing); the runtime recomputes them.
      ...(shares ? { dataActivePieShares: shares.join(',') } : {}),
      dataActivePieColors: colors.join(','),
    },
    hChildren: [
      caption,
      // A named image; its data is in the legend list beside it, which stays outside the image.
      element('div', { className: ['active-pie-graphic'], role: 'img', ariaLabel: `Pie chart: ${title}` }),
      element('ul', { className: ['active-chart-legend'] }, rows),
      element('p', { className: ['active-chart-status'], hidden: !status }, [text(status)]),
    ],
  };
}
