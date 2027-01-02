import { formatNumber } from '@vchernoy/calc';
import { mathBinding, scanPlaceholders } from '@vchernoy/remark-active/tex';
import { oneLine, resultText, type PageReading } from './page-reading';

type ShownValue = { expression: string; text: string; label?: string };

/** Every result the reader sees: values, formulas, meters and grids, each with its expression. The same line stands once. */
export function valueLines(reading: PageReading, locale: string | undefined): string[] {
  const lines = new Set<string>();
  for (const el of reading.visible('output[data-active-value], [data-active-tex], [data-active-meter], [data-active-chart="grid"]')) {
    for (const { expression, text, label } of valuesOf(el, reading, locale)) {
      const name = oneLine(expression);
      // A number written in a formula, such as {{12}}, isn't a result.
      if (name && text && !Number.isFinite(Number(name))) lines.add(`${name} = ${text}${label ? `   (${label})` : ''}`);
    }
  }
  return [...lines];
}

function valuesOf(el: HTMLElement, { text, evaluate }: PageReading, locale: string | undefined): ShownValue[] {
  const { activeValue, activeTex, activeMeter, activeGrid } = el.dataset;
  const part = (selector: string) => text(el.querySelector(selector));
  if (activeMeter !== undefined) return [{ expression: activeMeter, text: part('.active-meter-value'), label: part('.active-meter-label') }];
  if (activeGrid !== undefined) return [{ expression: activeGrid, text: part('.active-grid-text'), label: part('figcaption') }];
  if (activeTex !== undefined) {
    // A value in a chart's label is copied with the chart.
    if (el.closest('[data-active-chart]')) return [];
    return scanPlaceholders(activeTex).matches.map(({ source }) => {
      const { expression, format, problem } = mathBinding(source);
      const result = problem ? { kind: 'error' as const, message: problem } : evaluate(expression);
      return { expression, text: resultText(result, value => (format ? formatNumber(value, format, locale) : mathNumber(value))) };
    });
  }
  // A slider's own readout repeats its input.
  return activeValue === undefined || el.closest('.active-input') ? [] : [{ expression: activeValue, text: text(el) }];
}

/** A number in a formula without a format: no digit grouping, at most 6 decimals, like the formula shows. */
const mathNumber = (value: number) => String(Number.isInteger(value) ? value : Number(value.toFixed(6)));
