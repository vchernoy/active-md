import type { ElementContent } from 'hast';
import type { BarStack } from './chart.js';
import type { RowsDirectiveContext } from './directive-context.js';
import type { BarsTemplate, GeneratedBars } from './generator.js';
import { element, span, text, type FigureData } from './hast-nodes.js';

export type GeneratedBarsView = {
  /** The chart's name for screen readers. */
  title: string;
  caption: ElementContent;
  /** The figure's attributes for the chart's options and for its rows. */
  options: Record<string, string | string[]>;
  rows: Record<string, string>;
  template: BarsTemplate;
  stack: BarStack;
  /** The rows to show now; undefined in a hidden chart. */
  built: GeneratedBars | undefined;
};

/** The figure of a generated bar chart. It carries the template, from which the runtime builds the rows again. */
export function generatedBarsFigure({ title, caption, options, rows, template, stack, built }: GeneratedBarsView, toHast: RowsDirectiveContext['toHast']): FigureData {
  const { label, show, value, color, segments } = template;
  return {
    hName: 'figure',
    hProperties: {
      ...options,
      ...(segments ? { dataActiveBarStack: stack } : { dataActiveBar: value!, dataActiveBarColor: String(color) }),
      ...rows, dataActiveRowLabel: JSON.stringify(label), ...(show !== undefined ? { dataActiveRowShow: show } : {}),
      ...(built?.values !== undefined ? { dataActiveBarValues: built.values } : {}),
    },
    hChildren: [
      caption,
      element('ul', { className: ['active-chart-legend', 'active-bars-list'], role: 'list', ariaLabel: `Bar chart: ${title}`, ...(built?.empty ? { hidden: true } : {}) }, (built?.items ?? []).map(toHast)),
      ...(segments ? [legendList(segments, built)] : []),
      // Unlike in a written chart it is always there: the number of rows is live, and so is what it says about them.
      element('p', { className: ['active-chart-status'], hidden: !built?.status }, [text(built?.status ?? '')]),
    ],
  };
}

/** One entry per segment, with its expressions for the runtime; hidden while no bar shows the segment. */
function legendList(segments: NonNullable<BarsTemplate['segments']>, built: GeneratedBars | undefined): ElementContent {
  return element('ul', { className: ['active-chart-legend', 'active-bars-key'], ariaHidden: 'true' }, segments.map(({ label, value, color, show }, s) => element('li', {
    className: ['active-chart-item'], dataActiveColor: String(color), dataActiveSegment: value, ...(show !== undefined ? { dataActiveShow: show } : {}), ...(built && !built.key[s] ? { hidden: true } : {}),
  }, [span(['active-chart-swatch', `active-chart-c${color}`], []), span(['active-chart-label'], label)])));
}
