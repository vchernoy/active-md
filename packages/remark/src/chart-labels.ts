import { DEFAULT_LIMITS, formatNumber, parseFormat, type CompiledMissingExpression, type DisplayResult, type Format, type ScalarResult } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { Paragraph, Root } from 'mdast';
import type { LeafDirective, TextDirective } from 'mdast-util-directive';
import type { ChartLabel } from './directive-context.js';
import type { ControlLabelContext, createControlLabelRenderer } from './control-labels.js';
import { STRING_OUTPUT_LIMIT } from './generator.js';
import { cloneContent, labelSource, labelValues, nestedLabelControl } from './plugin-helpers.js';
import { numericBinding } from './numeric-binding.js';
import { blockSpaceHint, scanPlaceholders } from './tex.js';

/** Live and repeated chart labels share the document's existing quotas and callbacks (#775). */
export type ChartLabelContext = ControlLabelContext & {
  controlLabel: ReturnType<typeof createControlLabelRenderer>;
  showsMissing: { readonly missing: true };
  show: (result: ScalarResult, format: Format) => string;
};

export function createChartLabelRenderers(ctx: ChartLabelContext) {
  const { file, session, options, renderLimits, textOutput, readsInput, at, report,
    controlLabel, showsMissing: SHOWS_MISSING, show } = ctx;
  /**
   * A chart title or item label (#240). Without live values it is exactly controlLabel's text. With a
   * :value[expr]{format=…} or a non-constant {{expr | format}} the label is taken as written (as labels with
   * {{…}} are), constant placeholders are filled in, and each live value is the span a flow label uses for
   * its placeholders, so the runtime's value views update it. `text` is the current text (for text
   * alternatives), `name` is the label in messages (a live label's source, #392), `key` identifies the label for
   * duplicate and same-segments checks, and `content` is the label's markup: text nodes and live spans, never HTML
   * from the label. A string (#605), constant or not, is always such a span, with dir=auto as in :value. `copies`:
   * how many times the page repeats the label's text, for the budget of Calc text.
   */
  function chartLabel(node: LeafDirective | Paragraph, shown: boolean, copies = 1): ChartLabel {
    const values: TextDirective[] = [];
    labelValues(node, values);
    const source = labelSource(node, file);
    if (!values.length && !(source.includes('{{') && hasLivePlaceholder(source))) {
      const text = controlLabel(node).trim();
      return { text, name: text, key: text, content: text ? [{ type: 'text', value: text }] : [] };
    }
    // Controls (:slider, :edit …) still cannot run inside a label.
    const directive = nestedLabelControl(node, true);
    if (directive) {
      report({
        message: `:${directive.name} does not run inside a label. Use {{constant}} for a fixed value or put :value beside the chart or control for a live result`,
        severity: 'warning',
      }, at(directive));
    }
    const key = `\u0000${source.trim()}`;
    const plain = (text: string): ChartLabel => ({ text, name: text, key, content: text ? [{ type: 'text', value: text }] : [] });
    const fail = (message: string): ChartLabel => {
      report({ message: `chart label: ${message}`, severity: 'error' }, at(node));
      return plain(source.trim());
    };
    const limit = Math.min(4096, (options.limits ?? DEFAULT_LIMITS).maxSourceLength);
    if (source.length > limit) return fail('label exceeds the source limit');
    const base = node.children[0]?.position?.start.offset ?? 0;
    const parts: (string | ElementContent)[] = [];
    // Whether the text can change. If not, it is what identifies the label, as for a label written out.
    let varies = false;
    /** The text of a constant string in a hidden chart, whose span is empty. */
    const hiddenText = new Map<ElementContent, string>();
    const live = (expression: string, spec: string | undefined, format: Format, compiled: CompiledMissingExpression<DisplayResult>, where: { position?: Root['position'] }): ElementContent => {
      const result: ScalarResult = shown ? textOutput.accept(compiled.evaluate(), undefined, copies) : { kind: 'value', value: 0 };
      if (result.kind === 'error' && shown) report({ message: `chart label: ${expression}: ${result.message}`, severity: 'error' }, at(where));
      const fixed = compiled.string && !readsInput(compiled) ? compiled.evaluate() : undefined;
      varies ||= fixed?.kind !== 'string' || (shown && result.kind !== 'string');
      const element: ElementContent = {
        type: 'element', tagName: 'span',
        properties: { className: ['active-value', ...(result.kind === 'error' ? ['active-error'] : []), ...(result.kind === 'error' && result.message === STRING_OUTPUT_LIMIT ? ['active-text-limit'] : [])], ...(result.kind === 'string' ? { dir: 'auto' } : {}), dataActiveValue: expression, ...(spec ? { dataActiveFormat: spec } : {}) },
        children: [{ type: 'text', value: shown ? show(result, format) : '' }],
      };
      if (!shown && fixed?.kind === 'string') hiddenText.set(element, fixed.value);
      return element;
    };
    /** Text as written, with its {{…}} placeholders: constants filled in, the rest live. A string is a problem. */
    const scanText = (text: string): string | undefined => {
      const scan = scanPlaceholders(text, { escapes: true });
      if (scan.unclosed !== undefined) return 'unclosed interpolation';
      if (scan.malformed !== undefined) return 'malformed interpolation: inner braces must form a Calc block, as in {{ { y = 2; y } }}';
      for (const piece of scan.parts) {
        if (typeof piece === 'string') { parts.push(piece); continue; }
        if (++renderLimits.labelExpressions > 256) return 'document exceeds 256 label expressions';
        const placeholder = piece.source.trim();
        if (!placeholder) return 'malformed interpolation';
        const { expression, format, problem } = numericBinding(placeholder);
        if (problem) return problem;
        const compiled = session.compileDisplay(expression, 'value', undefined, SHOWS_MISSING);
        const diagnostic = compiled.diagnostics[0];
        if (diagnostic) return diagnostic.message + blockSpaceHint(text, piece);
        if (compiled.string) {
          if (format) return 'format requires a number';
          parts.push(live(expression, undefined, { kind: 'auto' }, compiled, node));
          continue;
        }
        if (compiled.constant !== undefined && Number.isFinite(compiled.constant)) { parts.push(formatNumber(compiled.constant, format ?? { kind: 'auto' }, options.locale)); continue; }
        if (!compiled.missing && !compiled.deps.size) {
          const result = compiled.evaluate();
          return result.kind === 'error' ? result.message : 'interpolation needs a proven finite numeric constant';
        }
        const spec = placeholder.includes('|') ? placeholder.slice(placeholder.indexOf('|') + 1).trim() : undefined;
        parts.push(live(expression, spec, format ?? { kind: 'auto' }, compiled, node));
      }
      return undefined;
    };
    let cursor = 0;
    for (const v of values) {
      const start = (v.position?.start.offset ?? base) - base, end = (v.position?.end.offset ?? base) - base;
      const problem = scanText(source.slice(cursor, start));
      if (problem) return fail(problem);
      cursor = end;
      if (++renderLimits.labelExpressions > 256) return fail('document exceeds 256 label expressions');
      // A :value in a label takes only format=; a problem shows ⚠ in its place, as a :value does.
      const expression = labelSource(v, file).trim();
      const attrs = v.attributes ?? {};
      const format = parseFormat(attrs.format ?? undefined);
      const compiled = session.compileDisplay(expression, 'value', undefined, SHOWS_MISSING);
      const problem2 = Object.keys(attrs).some(key => key !== 'format') ? 'a :value in a chart label accepts only format'
        : compiled.string && attrs.format !== undefined ? 'format requires a number'
        : typeof format === 'string' ? format : compiled.diagnostics[0]?.message;
      if (problem2) {
        // Reported whether or not the chart is shown, like an invalid {{…}}: it doesn't depend on values (#392).
        report({ message: `chart label: ${problem2}`, severity: 'error' }, at(v));
        varies = true;
        parts.push({ type: 'element', tagName: 'span', properties: { className: ['active-error'] }, children: [{ type: 'text', value: `⚠ ${problem2}` }] });
        continue;
      }
      parts.push(live(expression, attrs.format ?? undefined, format as Format, compiled, v));
    }
    const problem = scanText(source.slice(cursor));
    if (problem) return fail(problem);
    // Trim like the plain label; adjacent text merges into one node.
    const first = parts[0], last = parts.at(-1);
    if (typeof first === 'string') parts[0] = first.trimStart();
    if (typeof last === 'string') parts[parts.length - 1] = (parts.length === 1 ? parts[0] as string : last).trimEnd();
    const content: ElementContent[] = [];
    for (const part of parts) {
      if (typeof part !== 'string') { content.push(part); continue; }
      if (!part) continue;
      const prev = content.at(-1);
      if (prev?.type === 'text') prev.value += part;
      else content.push({ type: 'text', value: part });
    }
    const textOf = (c: ElementContent): string => (c.type === 'text' ? c.value : c.type === 'element' ? c.children.map(t => (t.type === 'text' ? t.value : '')).join('') : '');
    const text = content.map(textOf).join('');
    const fixedText = content.map(c => hiddenText.get(c) ?? textOf(c)).join('');
    // A constant that is empty text leaves no label, so it gets the message of a missing one.
    return { text, name: source.trim(), key: varies ? key : fixedText, content: varies || fixedText.trim() ? content : [] };
  }

  /** A label's markup shown a second time (a line chart's data table): its strings are repeated text for the budget. */
  function repeatLabel(content: readonly ElementContent[], where: { position?: Root['position'] }): ElementContent[] {
    const copy = cloneContent(content);
    for (const c of copy) {
      const text = c.type === 'element' && c.properties.dir === 'auto' ? c.children[0] : undefined;
      if (c.type !== 'element' || text?.type !== 'text') continue;
      const result = textOutput.accept({ kind: 'string', value: text.value });
      if (result.kind !== 'error') continue;
      report({ message: `chart label: ${String(c.properties.dataActiveValue)}: ${result.message}`, severity: 'error' }, at(where));
      delete c.properties.dir;
      c.properties.className = ['active-value', 'active-error', 'active-text-limit'];
      text.value = `⚠ ${result.message}`;
    }
    return copy;
  }

  /** Whether a label's source has a {{…}} placeholder that is valid and a string, can be missing (#547) or is not a constant: a live value. */
  function hasLivePlaceholder(source: string): boolean {
    const scan = scanPlaceholders(source, { escapes: true });
    if (scan.unclosed !== undefined || scan.malformed !== undefined) return false;
    return scan.parts.some(piece => {
      if (typeof piece === 'string') return false;
      const { expression, problem } = numericBinding(piece.source.trim());
      if (problem || !expression) return false;
      const compiled = session.compileDisplay(expression, 'value', undefined, SHOWS_MISSING);
      return !compiled.diagnostics.length && (!!compiled.string || !!compiled.missing || (compiled.constant === undefined && compiled.deps.size > 0));
    });
  }

  return { chartLabel, repeatLabel };
}
