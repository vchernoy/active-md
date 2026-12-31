import { parseFormat, type Format } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import type { ChartLabel } from './directive-context.js';
import type { ControlLabelContext, createControlLabelRenderer } from './control-labels.js';
import type { createChartLabelRenderers } from './chart-labels.js';

/** Shared attribute/title helpers retain the document's existing session and label renderers (#775). */
export type ChartHelpersContext = {
  session: ControlLabelContext['session'];
  controlLabel: ReturnType<typeof createControlLabelRenderer>;
  chartLabel: ReturnType<typeof createChartLabelRenderers>['chartLabel'];
};

export function createChartHelpers(ctx: ChartHelpersContext) {
  const { session, controlLabel, chartLabel } = ctx;
  /** A live expression from an attribute: compiled, or an error message for the directive. */
  function liveAttribute(raw: string | null | undefined, what: string): ReturnType<typeof session.compile> | string {
    if (!raw?.trim()) return `${what} needs a calc expression`;
    const compiled = session.compile(raw.trim(), 'value');
    const diagnostic = compiled.diagnostics[0];
    return diagnostic ? `${what}: ${diagnostic.message}` : compiled;
  }

  /** A title from the bracket label of a container (its first paragraph) or a leaf. */
  function titleOf(node: ContainerDirective | LeafDirective | TextDirective): string {
    if (node.type !== 'containerDirective') return controlLabel(node).trim();
    const label = node.children[0];
    return label?.type === 'paragraph' && label.data?.directiveLabel ? controlLabel(label).trim() : '';
  }

  function formatAttribute(raw: string | null | undefined): Format | string {
    return raw === undefined || raw === null ? { kind: 'auto' } : parseFormat(raw);
  }

  function caption(title: string | ChartLabel): ElementContent {
    return { type: 'element', tagName: 'figcaption', properties: { className: ['active-chart-title'] }, children: typeof title === 'string' ? [{ type: 'text', value: title }] : title.content };
  }

  /** A chart's title from its container's bracket label, with live values (#240); empty without one. */
  function chartTitle(node: ContainerDirective, shown: boolean): ChartLabel {
    const label = node.children[0];
    return label?.type === 'paragraph' && label.data?.directiveLabel ? chartLabel(label, shown) : { text: '', name: '', key: '', content: [] };
  }

  return { liveAttribute, titleOf, formatAttribute, caption, chartTitle };
}
