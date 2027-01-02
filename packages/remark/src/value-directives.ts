import { parseFormat, type Format, type ScalarResult } from '@vchernoy/calc';
import type { TextDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { cellUnits, type CellUnits } from './cell-text.js';
import type { DirectiveBaseContext, LiveAttrFn, Session, ShowErrorFn } from './directive-context.js';
import { labelSource } from './plugin-helpers.js';
import type { StringOutput } from './string-output.js';
import { cutLabelProblem, ignoredAttributes, unitProblem, type ValueAttributes } from './value-check.js';
import { valueMarkup } from './value-markup.js';
import { readValueTone } from './value-tone.js';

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

export function renderValue(node: TextDirective, attrs: ValueAttributes, ctx: ValueContext): void {
  const { file, session, textOutput, showsMissing, showError, liveAttribute, show, at, report, isVisible } = ctx;
  const fail = (message: string) => report({ message, severity: 'error' }, at(node));
  const shown = isVisible(node);

  const expression = labelSource(node, file).trim();
  const format = parseFormat(attrs.format ?? undefined);
  const compiled = session.compileDisplay(expression, 'value', undefined, showsMissing);
  const isText = !!compiled.string, invalid = compiled.diagnostics[0]?.message;
  const wrongUnit = unitProblem(attrs, isText);
  const problem = cutLabelProblem(node, String(file.value), invalid)
    ?? (isText && attrs.format !== undefined ? 'format requires a number' : typeof format === 'string' ? format : wrongUnit ?? invalid);

  // These checks don't depend on a value, so they are reported in a hidden block too, as for grids (#354).
  const ignored = ignoredAttributes(attrs);
  if (ignored) report({ message: ignored, severity: 'warning' }, at(node));
  if (problem && shown) return showError(node, problem);
  if (wrongUnit && !shown) fail(wrongUnit);

  const result: ScalarResult = shown ? textOutput.accept(compiled.evaluate()) : { kind: 'value', value: 0 };
  if (result.kind === 'error') fail(result.message);
  const tone = readValueTone(attrs, { shown, liveAttribute, fail });
  const units = cellUnits(attrs.prefix, attrs.suffix);
  const { tagName, properties, children } = valueMarkup({
    expression, attrs, units, result, tone, shownText: shown ? show(result, format as Format, units) : '',
  });
  node.data = { hName: tagName, hProperties: properties, hChildren: children };
}
