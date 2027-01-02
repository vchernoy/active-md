import type { ScalarResult } from '@vchernoy/calc';
import type { Element } from 'hast';
import type { CellUnits } from './cell-text.js';
import type { Tone } from './cell-tone.js';
import { element, text } from './hast-nodes.js';
import { STRING_OUTPUT_LIMIT } from './string-output.js';
import type { ValueAttributes } from './value-check.js';

/** A :value that has passed every check. */
export type ValueView = {
  expression: string;
  attrs: ValueAttributes;
  units: CellUnits | undefined;
  /** What it is now. */
  result: ScalarResult;
  tone: Tone | undefined;
  /** What it shows now: nothing in a hidden block. */
  shownText: string;
};

/** The element of a :value. Its attributes tell the runtime how to update it. */
export function valueMarkup({ expression, attrs, units, result, tone, shownText }: ValueView): Element {
  const good = attrs.good?.trim(), bad = attrs.bad?.trim();
  return element('output', {
    className: valueClasses(result, tone),
    ...(result.kind === 'string' ? { dir: 'auto' } : {}),
    dataActiveValue: expression, ...(attrs.format ? { dataActiveFormat: attrs.format } : {}),
    ...(units?.prefix !== undefined ? { dataActiveValuePrefix: units.prefix } : {}), ...(units?.suffix !== undefined ? { dataActiveValueSuffix: units.suffix } : {}),
    ...(good ? { dataActiveGood: good } : {}), ...(bad ? { dataActiveBad: bad } : {}),
    ariaLive: 'polite',
  }, [text(shownText)]);
}

/** An error and a missing number (#547) have no tone. */
function valueClasses(result: ScalarResult, tone: Tone | undefined): string[] {
  if (result.kind === 'error') return ['active-value', 'active-error', ...(result.message === STRING_OUTPUT_LIMIT ? ['active-text-limit'] : [])];
  return ['active-value', ...(tone && result.kind !== 'none' ? [`active-tone-${tone}`] : [])];
}
