import type { InlineMath, Math } from 'mdast-util-math';
import type { VFile } from 'vfile';
import type { DirectiveBaseContext, Session } from './directive-context.js';
import type { NumberResult } from './number-results.js';
import { numericBinding } from './numeric-binding.js';
import { substitute } from './formula-values.js';
import { blockSpaceHint, scanPlaceholders } from './placeholder-scan.js';
import { texLogging, texLoggingMessage, texMacro, texMacroMessage } from './tex-commands.js';
import { DEEPEST_TEX_VALUE, MAX_TEX_DEPTH, TEX_MAY_BE_TOO_DEEP, TEX_TOO_DEEP, texDepth } from './tex-depth.js';

/** Math views use the document's existing evaluation and diagnostic context (#775). */
export type MathContext = DirectiveBaseContext & {
  file: VFile;
  session: Session;
  locale: string | undefined;
  showsMissing: { readonly missing: true };
};

export function renderMath(node: Math | InlineMath, ctx: MathContext): void {
  const { file, session, locale, showsMissing: SHOWS_MISSING, at, report, isVisible } = ctx;
  // `$$…$$` written inside a line is inline math to remark-math, but authors mean display math.
  const start = node.position?.start.offset;
  const display = node.type === 'math' || (start !== undefined && String(file.value).startsWith('$$', start));
  const scan = scanPlaceholders(node.value);
  if (scan.unclosed !== undefined && isVisible(node)) report({ message: `unclosed {{ in math (at character ${scan.unclosed + 1} of the formula)`, severity: 'error' }, at(node));
  const exprs = scan.matches.map(m => m.source.trim());
  const results: NumberResult[] = exprs.map((e, index) => {
    const binding = numericBinding(e);
    const c = session.compile(binding.expression, 'math', undefined, SHOWS_MISSING);
    const r: NumberResult = isVisible(node) ? c.evaluate() : { kind: 'value', value: 0 };
    // The formula only shows a red "?", so the author needs the reason: a compile or an evaluation error.
    const problem = binding.problem ?? c.diagnostics[0]?.message ?? (r.kind === 'error' ? r.message : undefined);
    if (problem && isVisible(node)) report({ message: `in {{${e}}}: ${problem}${c.diagnostics.length ? blockSpaceHint(node.value, scan.matches[index]!) : ''}`, severity: 'error' }, at(node));
    return r;
  });
  const tex = substitute(node.value, results, locale);
  // KaTeX shows only a red formula; the author also gets the reason and the place (#243). A value
  // can add a few levels (a negative number before ^ is wrapped in \left(…\right)), so also warn
  // when the formula fits now but would not for the deepest substitution.
  // A macro could build nesting or work the source doesn't show, so it is refused (#250).
  const macro = texMacro(tex);
  const logging = texLogging(tex);
  if (isVisible(node) && macro !== undefined) report({ message: texMacroMessage(macro), severity: 'error' }, at(node));
  else if (isVisible(node) && logging !== undefined) report({ message: texLoggingMessage(logging), severity: 'error' }, at(node));
  else if (isVisible(node) && texDepth(tex) > MAX_TEX_DEPTH) report({ message: TEX_TOO_DEEP, severity: 'error' }, at(node));
  else if (isVisible(node) && results.length && texDepth(substitute(node.value, results.map(() => ({ kind: 'value', value: DEEPEST_TEX_VALUE })), locale)) > MAX_TEX_DEPTH) {
    report({ message: TEX_MAY_BE_TOO_DEEP, severity: 'warning' }, at(node));
  }
  node.data = {
    hName: node.type === 'math' ? 'div' : 'span',
    hProperties: { className: ['active-math', display ? 'active-math-display' : 'active-math-inline'], dataActiveTex: node.value, ...(display ? { dataActiveDisplay: 'true' } : {}) },
    hChildren: [{ type: 'text', value: tex }],
  };
}
