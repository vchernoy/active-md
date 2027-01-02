import type { Element, ElementContent } from 'hast';
import type { RowsDirectiveContext } from './directive-context.js';
import type { GeneratedTable } from './generated-table.js';
import { element, text } from './hast-nodes.js';
import type { Column } from './table-columns.js';
import type { TableOptions } from './table-options.js';

export type TableView = {
  title: string;
  /** The table's format as written. */
  spec: string | null | undefined;
  options: TableOptions;
  columns: readonly Column[];
  /** The rows to show now; undefined in a hidden table. */
  built: GeneratedTable | undefined;
};
type TableData = { hName: 'div'; hProperties: Element['properties']; hChildren: ElementContent[] };

/** The box of a generated table. It carries the expressions, from which the runtime makes the rows again. */
export function tableFigure({ title, spec, options: { gen, hiddenCaption, sort }, columns, built }: TableView, { rowProperties, toHast }: Pick<RowsDirectiveContext, 'rowProperties' | 'toHast'>): TableData {
  return {
    hName: 'div',
    hProperties: {
      className: ['active-table'], dataActiveChart: 'table', ...rowProperties(gen),
      ...(sort ? { dataActiveSortBy: sort.by, dataActiveOrder: sort.order } : {}), ...(spec !== undefined ? { dataActiveFormat: spec ?? '' } : {}),
    },
    hChildren: [
      // The table scrolls sideways inside this box on narrow screens, never the page; keyboard users can focus it to scroll.
      element('div', { className: ['active-table-scroll'], role: 'region', tabIndex: 0, ariaLabel: title }, [
        element('table', {}, [
          element('caption', { className: ['active-chart-title', ...(hiddenCaption ? ['active-visually-hidden'] : [])] }, [text(title)]),
          element('thead', {}, [element('tr', {}, columns.map(headerCell))]),
          element('tbody', {}, (built?.rows ?? []).map(toHast)),
        ]),
      ]),
      element('p', { className: ['active-chart-status'], hidden: !built?.status }, [text(built?.status ?? '')]),
    ],
  };
}

function headerCell({ header, expression, spec, units, tone }: Column): Element {
  return element('th', {
    scope: 'col', dataActiveCell: expression, ...(spec !== undefined ? { dataActiveFormat: spec } : {}),
    ...(units?.prefix !== undefined ? { dataActiveCellPrefix: units.prefix } : {}), ...(units?.suffix !== undefined ? { dataActiveCellSuffix: units.suffix } : {}),
    ...(tone?.good !== undefined ? { dataActiveCellGood: tone.good } : {}), ...(tone?.bad !== undefined ? { dataActiveCellBad: tone.bad } : {}),
  }, [text(header)]);
}
