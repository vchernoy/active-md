import { formatNumber } from '@vchernoy/calc';
import { resultText, type PageReading } from './page-reading';

/** Rows of one table, chart or flowchart to copy; the rest is a count. */
export const MAX_COPIED_ROWS = 20;

/** `intro` stands above the rows, if there are any. */
type Block = { kind: string; intro?: string[]; rows: string[]; each: 'row' | 'item' };

/** The tables, charts and flowcharts that the reader sees, each with its title and its rows. */
export function chartBlocks(reading: PageReading, locale: string | undefined): string[] {
  return reading.visible('[data-active-chart]').flatMap(el => {
    const title = reading.text(el.querySelector('caption, figcaption'));
    const block = blockOf(el, reading, locale);
    if (!block) return [];
    const { kind, intro = [], rows, each } = block;
    const status = reading.visible('.active-chart-status', el).map(reading.text).filter(Boolean);
    return [[`${kind}: ${title}`, ...(rows.length ? intro : []), ...rows.slice(0, MAX_COPIED_ROWS), ...more(rows.length - MAX_COPIED_ROWS, each), ...status].join('\n')];
  });
}

const more = (count: number, what: string) => (count > 0 ? [`… ${count} more ${what}${count === 1 ? '' : 's'}`] : []);

function blockOf(el: HTMLElement, reading: PageReading, locale: string | undefined): Block | undefined {
  const texts = (selector: string) => reading.visible(selector, el).map(reading.text);
  switch (el.dataset.activeChart) {
    case 'table': return { kind: 'Table', ...tableRows(el, reading) };
    case 'line': return { kind: 'Chart', ...tableRows(el, reading) }; // its numbers stand in a table
    case 'pie': case 'numberline': return { kind: 'Chart', rows: legendRows(el, '.active-chart-legend > li', reading, locale), each: 'item' };
    case 'bars': return { kind: 'Chart', rows: legendRows(el, '.active-bars-list > li', reading, locale), each: 'item' };
    case 'shape': return { kind: 'Chart', rows: texts('.active-shape-text'), each: 'item' };
    case 'flow': return { kind: 'Flowchart', rows: texts('.active-flow-steps > li'), each: 'item' };
    default: return undefined; // A grid is one number, listed with the values.
  }
}

/** A Markdown table. */
function tableRows(el: HTMLElement, { isVisible, visible, text }: PageReading): Omit<Block, 'kind'> {
  const cells = (row: Element) => `| ${[...row.children].filter(isVisible).map(cell => text(cell).replace(/[\\|]/g, '\\$&')).join(' | ')} |`;
  const columns = visible('thead th', el).length;
  return {
    intro: [...visible('thead tr', el).map(cells), `|${'---|'.repeat(columns)}`],
    rows: visible('tbody tr', el).map(cells),
    each: 'row',
  };
}

/** The label and the number of each slice, bar or mark. */
function legendRows(el: HTMLElement, selector: string, { visible, text, evaluate }: PageReading, locale: string | undefined): string[] {
  return visible(selector, el).map(li => {
    // A stacked bar's text already names its segments and total.
    if (li.querySelector('.active-bar-parts')) return text(li);
    // labels=none shows a pie's proportions only as a picture, so the text gives the numbers it is drawn from.
    const drawn = el.dataset.activePieLabels === 'none' && !el.querySelector('.active-error') ? li.dataset.activeSlice : undefined;
    const number = text(li.querySelector('.active-chart-share'))
      || (drawn === undefined ? '' : resultText(evaluate(drawn), value => formatNumber(value, undefined, locale)));
    return [text(li.querySelector('.active-chart-label')), number].filter(Boolean).join(': ');
  });
}
