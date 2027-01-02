import { parseFormat, type Format, type ScalarResult } from '@vchernoy/calc';
import type { TextDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { MAX_UNIT_LENGTH, cellUnits, unitFits, unitText, type CellUnits } from './cell-text.js';
import type { DirectiveBaseContext, LiveAttrFn, Session, ShowErrorFn } from './directive-context.js';
import { labelSource } from './plugin-helpers.js';
import { STRING_OUTPUT_LIMIT, type StringOutput } from './string-output.js';

const VALUE_KEYS = ['format', 'prefix', 'suffix', 'good', 'bad'];

/** Value views share the existing document evaluation, output budget and diagnostic helpers (#775). */
export type ValueContext = DirectiveBaseContext & {
  file: VFile;
  session: Session;
  textOutput: StringOutput;
  showsMissing: { readonly missing: true };
  showError: ShowErrorFn;
  liveAttribute: LiveAttrFn;
  show: (result: ScalarResult, format: Format, units?: CellUnits) => string;
};

export function renderValue(node: TextDirective, attrs: Record<string, string | null | undefined>, ctx: ValueContext): void {
  const { file, session, textOutput, showsMissing: SHOWS_MISSING, showError, liveAttribute, show,
    at, report, isVisible } = ctx;

  const expr = labelSource(node, file).trim();
  const format = parseFormat(attrs.format ?? undefined);
  const compiled = session.compileDisplay(expr, 'value', undefined, SHOWS_MISSING);
  // Markdown ends the label at a `]` inside a string literal, and reads no label after an unbalanced `[` (#595).
  // Look ahead only when the label already failed, and no further than a literal can reach, so a long
  // line of valid values is not rescanned once per value.
  const unterminated = compiled.diagnostics[0]?.message === 'unterminated string literal';
  const end = node.position?.end.offset;
  const after = end !== undefined && (unterminated || !node.children.length)
    ? /^[^\n]*/.exec(String(file.value).slice(end, end + 8192))![0] : '';
  // Ordered index lookups, not a regex: `[`, then a quote, then another `[`, all before the first `]`.
  const close = after.indexOf(']');
  const open = after.startsWith('[') ? after.slice(1, close < 0 ? after.length : close) : '';
  const quote = open.indexOf('"');
  const cut = (unterminated && after.includes('"')) || (!node.children.length && quote >= 0 && open.includes('[', quote + 1));
  // Units (#635): literal text around a number, with the rules of a table column's (#607).
  const unitProblem = (['prefix', 'suffix'] as const).map(name => {
    const text = unitText(attrs[name]);
    return text !== undefined && !unitFits(text) ? `${name} can have at most ${MAX_UNIT_LENGTH} characters`
      : text !== undefined && compiled.string ? `${name} requires a number` : undefined;
  }).find(Boolean);
  const units = cellUnits(attrs.prefix, attrs.suffix);
  const problem = cut ? 'a [ or ] inside a string literal breaks the :value label; define the text as a named Calc value and use :value[name]'
    : compiled.string && attrs.format !== undefined ? 'format requires a number'
    : typeof format === 'string' ? format : unitProblem ?? compiled.diagnostics[0]?.message;
  // Other attributes were always ignored; say so, without changing what the page shows.
  const unknown = Object.keys(attrs).filter(key => !VALUE_KEYS.includes(key));
  // These checks don't depend on a value, so they are reported in a hidden block too, as for grids (#354).
  if (unknown.length) report({ message: `value accepts only format, prefix, suffix, good and bad; ${unknown.map(key => `"${key}"`).join(', ')} ${unknown.length === 1 ? 'is' : 'are'} ignored`, severity: 'warning' }, at(node));
  if (problem && isVisible(node)) return showError(node, problem);
  if (unitProblem && !isVisible(node)) report({ message: unitProblem, severity: 'error' }, at(node));
  const result: ScalarResult = isVisible(node) ? textOutput.accept(compiled.evaluate()) : { kind: 'value', value: 0 };
  if (result.kind === 'error') report({ message: result.message, severity: 'error' }, at(node));
  // Tone (#170): good= and bad= conditions; bad wins. Both are checked, and an error in either is reported
  // and gives no tone, as in the runtime. A missing number (#547) has no tone.
  const holds: Partial<Record<'good' | 'bad', boolean>> = {};
  let toneError = false;
  for (const key of ['bad', 'good'] as const) {
    if (attrs[key] === undefined) continue;
    const condition = liveAttribute(attrs[key], `value ${key}`);
    if (typeof condition === 'string') { toneError = true; if (isVisible(node)) report({ message: condition, severity: 'error' }, at(node)); continue; }
    if (!isVisible(node)) continue;
    const r = condition.evaluate();
    if (r.kind === 'error') { toneError = true; report({ message: `value ${key}: ${r.message}`, severity: 'error' }, at(node)); }
    else holds[key] = r.value !== 0;
  }
  const tone = toneError ? undefined : holds.bad ? 'bad' : holds.good ? 'good' : undefined;
  node.data = {
    hName: 'output',
    hProperties: {
      className: ['active-value', ...(result.kind === 'error' ? ['active-error'] : []), ...(result.kind === 'error' && result.message === STRING_OUTPUT_LIMIT ? ['active-text-limit'] : []), ...(tone && result.kind !== 'error' && result.kind !== 'none' ? [`active-tone-${tone}`] : [])],
      ...(result.kind === 'string' ? { dir: 'auto' } : {}),
      dataActiveValue: expr, ...(attrs.format ? { dataActiveFormat: attrs.format } : {}),
      ...(units?.prefix !== undefined ? { dataActiveValuePrefix: units.prefix } : {}), ...(units?.suffix !== undefined ? { dataActiveValueSuffix: units.suffix } : {}),
      ...(attrs.good?.trim() ? { dataActiveGood: attrs.good.trim() } : {}), ...(attrs.bad?.trim() ? { dataActiveBad: attrs.bad.trim() } : {}),
      ariaLive: 'polite',
    },
    hChildren: [{ type: 'text', value: isVisible(node) ? show(result, format as Format, units) : '' }],
  };
}
