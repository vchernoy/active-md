import type { TextDirective } from 'mdast-util-directive';
import { MAX_UNIT_LENGTH, unitFits, unitText } from './cell-text.js';

/*
 * What can be wrong with a :value whatever the inputs are now. Each check gives its message, or undefined.
 */

export type ValueAttributes = NonNullable<TextDirective['attributes']>;

const VALUE_KEYS = ['format', 'prefix', 'suffix', 'good', 'bad'];

/** A warning about attributes that have no meaning here. They were always ignored, and the page shows the same. */
export function ignoredAttributes(attrs: ValueAttributes): string | undefined {
  const unknown = Object.keys(attrs).filter(key => !VALUE_KEYS.includes(key));
  if (!unknown.length) return undefined;
  return `value accepts only format, prefix, suffix, good and bad; ${unknown.map(key => `"${key}"`).join(', ')} ${unknown.length === 1 ? 'is' : 'are'} ignored`;
}

/** The units (#635) are literal text around a number, with the rules of a table column's (#607). `isText`: the value is a string. */
export function unitProblem(attrs: ValueAttributes, isText: boolean): string | undefined {
  for (const name of ['prefix', 'suffix'] as const) {
    const text = unitText(attrs[name]);
    if (text === undefined) continue;
    if (!unitFits(text)) return `${name} can have at most ${MAX_UNIT_LENGTH} characters`;
    if (isText) return `${name} requires a number`;
  }
  return undefined;
}

/**
 * Markdown ends the label at a `]` inside a string literal, and reads no label after an unbalanced `[` (#595). Then the
 * rest of the label follows the directive as text. `source`: the document. `problem`: what Calc says about the label.
 */
export function cutLabelProblem(node: TextDirective, source: string, problem: string | undefined): string | undefined {
  const unterminated = problem === 'unterminated string literal', unlabelled = !node.children.length;
  const end = node.position?.end.offset;
  // Look ahead only when the label already failed, and no further than a literal can reach, so a long
  // line of valid values is not rescanned once per value.
  if (end === undefined || !(unterminated || unlabelled)) return undefined;
  const after = /^[^\n]*/.exec(source.slice(end, end + 8192))![0];
  if (!(unterminated && after.includes('"')) && !(unlabelled && startsOpenLiteral(after))) return undefined;
  return 'a [ or ] inside a string literal breaks the :value label; define the text as a named Calc value and use :value[name]';
}

/** `[`, then a quote, then another `[`, all before the first `]`. Ordered index lookups and not a regex, which could take long. */
function startsOpenLiteral(text: string): boolean {
  if (!text.startsWith('[')) return false;
  const close = text.indexOf(']');
  const label = text.slice(1, close < 0 ? text.length : close);
  const quote = label.indexOf('"');
  return quote >= 0 && label.includes('[', quote + 1);
}
