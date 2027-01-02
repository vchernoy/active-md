import { formatNumber } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import { element, span, type FigureData } from './hast-nodes.js';
import { numberLine, type Mark } from './numberline-drawing.js';
import type { NumberlineMark, failedMark } from './numberline-marks.js';
import type { NumberlineOptions } from './numberline-options.js';

export type NumberlineView = {
  title: string;
  caption: ElementContent;
  /** The attributes of the figure. */
  properties: FigureData['hProperties'];
  options: NumberlineOptions;
  marks: readonly NumberlineMark[];
  /** False in a hidden branch: nothing is evaluated, so the figure has neither a drawing nor values. */
  shown: boolean;
  failed: ReturnType<typeof failedMark>;
  locale: string | undefined;
};

/** The figure of a number line. The list of marks with their values is the text alternative of the drawing. */
export function numberlineFigure({ title, caption, properties, options, marks, shown, failed, locale }: NumberlineView): FigureData {
  const { min, max, ticks, format } = options;
  const drawing = shown && !failed ? numberLine(min, max, ticks, marks.map(drawnMark), format, locale) : undefined;
  const valueOf = (mark: NumberlineMark): string => {
    if (!shown) return '';
    if (failed) return failed.mark === mark ? `⚠ ${failed.message}` : '';
    return valuesOf(mark).map(value => formatNumber(value, format, locale)).join(' to ');
  };
  return {
    hName: 'figure',
    hProperties: properties,
    hChildren: [
      caption,
      // The drawing goes in after sanitizing (rehypeActivePies), from this checked JSON.
      element('div', { className: ['active-visual-graphic'], ...(drawing ? { dataActiveSvg: JSON.stringify(drawing) } : {}) }),
      element('ul', { className: ['active-chart-legend', 'active-marks-list'], role: 'list', ariaLabel: `Number line: ${title}` }, marks.map(mark => element('li', {
        className: ['active-chart-item'], dataActiveColor: String(mark.color),
        ...(mark.kind === 'point' ? { dataActivePoint: mark.expressions[0]! } : { dataActiveFrom: mark.expressions[0]!, dataActiveTo: mark.expressions[1]! }),
      }, [
        span(['active-chart-swatch', `active-chart-c${mark.color}`, ...(mark.kind === 'range' ? ['active-chart-swatch-range'] : [])], []),
        span(['active-chart-label'], mark.label),
        span(['active-chart-share', ...(failed?.mark === mark ? ['active-error'] : [])], valueOf(mark)),
      ]))),
    ],
  };
}

const valuesOf = (mark: NumberlineMark): number[] => mark.results.map(result => (result.kind === 'value' ? result.value : NaN));

function drawnMark(mark: NumberlineMark): Mark {
  const [first, second] = valuesOf(mark);
  return mark.kind === 'point' ? { kind: 'point', value: first!, color: mark.color } : { kind: 'range', from: first!, to: second!, color: mark.color };
}
