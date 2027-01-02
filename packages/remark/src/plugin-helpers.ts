import type { ElementContent } from 'hast';
import type { Paragraph, Parent, Root, RootContent } from 'mdast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import { toString } from 'mdast-util-to-string';
import type { VFile } from 'vfile';
import { CODE_HIGHLIGHT_LIMITS, VIEWPORT_HIGHLIGHT_LIMITS, highlightBytes } from './highlight.js';

type Directive = TextDirective | LeafDirective | ContainerDirective;

/**
 * Says why an explicit step misses the starting value and how to fix it: the step counts from the range's start,
 * so show that sequence and the nearest starts that would reach the value.
 */
export function offStepMessage(name: string, value: number, base: number, step: number): string {
  const tidy = (n: number) => Number(n.toPrecision(15));
  const sequence = [0, 1, 2].map(k => tidy(base + k * step)).join(', ');
  // The starts nearest to the current one that the value is a whole number of steps from: one just above, one just below.
  const above = value - Math.floor((value - base) / step) * step;
  // Round away float noise only when the rounded start still reaches the value; suggest only starts that do.
  const start = (raw: number) => (onStep(value, tidy(raw), step) ? tidy(raw) : raw);
  const starts = [start(above - step), start(above)].filter(s => s <= value && (base < 0 || s >= 0) && onStep(value, s, step));
  const fix = starts.length ? `start the range at ${starts.join(' or ')}, or ` : '';
  return `${name} starts at ${value}, but step ${step} counts from ${base} (${sequence}, …) and never reaches it: ${fix}use a step that does`;
}

/** Whether value = base + k·step for a whole k (within floating-point noise). */
export function onStep(value: number, base: number, step: number): boolean {
  const k = (value - base) / step;
  return Math.abs(k - Math.round(k)) < 1e-9;
}

/** A slider step that gives about 100 positions, rounded to 1, 2 or 5 × 10^k. */
export function sliderStep(min: number, max: number): number {
  const raw = (max - min) / 100;
  if (!(raw > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return Number(((m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p).toPrecision(12));
}

/**
 * The directive label exactly as written. The label is parsed as Markdown, so `:value[2*3*4]` has an
 * emphasis child; flattening it to text would drop the operators. Use the source between the children.
 */
export function labelSource(node: Directive | Paragraph, file: VFile): string {
  const first = node.children[0]?.position?.start.offset;
  const last = node.children[node.children.length - 1]?.position?.end.offset;
  if (first === undefined || last === undefined) return toString(node);
  const source = String(file.value).slice(first, last);
  // In a table cell GFM reads `\|` as a pipe wherever it stands, but the source still has the backslash (#605).
  return cellDirectives.has(node) ? source.replace(/\\([\\|])/g, (pair, next: string) => (next === '|' ? '|' : pair)) : source;
}

/**
 * The text directives inside GFM table cells (#605). A cell can't hold a bare `|`, so `{{x \| fmt}}` in a
 * directive label there is written with an escaped pipe; outside a cell `\|` keeps its meaning. Keyed by
 * node, so documents never share an entry.
 */
const cellDirectives = new WeakSet<object>();
export function markCellDirectives(parent: Parent, inCell = false): void {
  for (const node of parent.children) {
    if (inCell && node.type === 'textDirective') cellDirectives.add(node);
    if ('children' in node) markCellDirectives(node as Parent, inCell || node.type === 'tableCell');
  }
}

/** Text directive names the compiler gives meaning to; any other ":name" is literal text. */
const KNOWN_TEXT_DIRECTIVES = new Set(['input', 'edit', 'slider', 'checkbox', 'value', 'mark', 'answer', 'meter']);
/** Whether a node is such literal text: with everything in it, it is shown as its source. */
export const isLiteralDirective = (node: RootContent): boolean => node.type === 'textDirective' && !KNOWN_TEXT_DIRECTIVES.has(node.name);

/**
 * Find the first active binding that would be flattened rather than rendered in a label. A chart label
 * (`liveValues`) renders :value (#240), so only controls are left.
 */
export function nestedLabelControl(node: Parent, liveValues = false): TextDirective | undefined {
  for (const child of node.children) {
    // Unknown directives are preserved as one literal source string by labelText.
    if (isLiteralDirective(child)) continue;
    if (child.type === 'textDirective' && liveValues && child.name === 'value') continue;
    if (child.type === 'textDirective' && ['value', 'input', 'edit', 'slider', 'checkbox', 'meter'].includes(child.name)) return child;
    if ('children' in child) {
      const nested = nestedLabelControl(child, liveValues);
      if (nested) return nested;
    }
  }
}

/** A deep copy of label markup, for a label shown in two places (#240). */
export function cloneContent(content: readonly ElementContent[]): ElementContent[] {
  return content.map(c => (c.type === 'element' ? { ...c, properties: { ...c.properties }, children: cloneContent(c.children) } : { ...c }));
}

/** The :value directives of a label, in order (#240); unknown directives are literal text, so not searched. */
export function labelValues(node: Parent, found: TextDirective[]): void {
  for (const child of node.children) {
    if (isLiteralDirective(child)) continue;
    if (child.type === 'textDirective' && child.name === 'value') { found.push(child); continue; }
    if ('children' in child) labelValues(child, found);
  }
}

/**
 * A label flattened to plain text, like `toString`, except that an unknown text directive keeps its
 * source: Markdown reads the ":1" in "3:1" or the ":10" in "16:10" as a directive named "1" or "10".
 */
export function labelText(node: RootContent, file: VFile): string {
  if (isLiteralDirective(node)) return sourceOf(node as TextDirective, file);
  if ('value' in node && typeof node.value === 'string') return node.value;
  if (node.type === 'image' || node.type === 'imageReference') return node.alt ?? '';
  return 'children' in node ? node.children.map(child => labelText(child as RootContent, file)).join('') : '';
}

export function sourceOf(node: Directive, file: VFile): string {
  const start = node.position?.start.offset, end = node.position?.end.offset;
  if (start !== undefined && end !== undefined) return String(file.value).slice(start, end);
  return `:${node.name}${toString(node) ? `[${toString(node)}]` : ''}`;
}

const isStandaloneControl = (node: RootContent): boolean => {
  const data = (node as { data?: { hName?: string; hProperties?: { className?: unknown } } }).data;
  const className = data?.hProperties?.className;
  return (data?.hName === 'p' || data?.hName === 'label') && Array.isArray(className) && className.includes('active-control');
};

/**
 * Wrap each run of two or more consecutive standalone controls (::edit, ::slider, :::select) in
 * <div class="active-control-group">; style.css aligns a group's labels and boxes in columns (#189).
 */
export function groupControls(parent: Parent): void {
  for (let i = 0; i < parent.children.length; i++) {
    const node = parent.children[i]!;
    if (!isStandaloneControl(node)) {
      if ('children' in node) groupControls(node as Parent);
      continue;
    }
    let end = i + 1;
    while (end < parent.children.length && isStandaloneControl(parent.children[end]!)) end++;
    if (end - i < 2) continue;
    const run = parent.children.slice(i, end);
    const group = { type: 'containerDirective', name: 'active-control-group', attributes: {}, children: run,
      data: { hName: 'div', hProperties: { className: ['active-control-group'] } } } as unknown as RootContent;
    parent.children.splice(i, end - i, group as never);
  }
}

/** Bound the metadata to the same input budget that the browser checks independently. */
export function markHighlightCode(tree: Root, viewport: boolean): void {
  let count = 0, total = 0;
  const maxBlocks = viewport ? VIEWPORT_HIGHLIGHT_LIMITS.markers : CODE_HIGHLIGHT_LIMITS.blocks;
  const maxBytes = viewport ? VIEWPORT_HIGHLIGHT_LIMITS.markerBytes : CODE_HIGHLIGHT_LIMITS.aggregate;
  walk(tree, node => {
    if (node.type !== 'code' || count >= maxBlocks ||
      (node.lang !== 'python' && node.lang !== 'py') || node.meta || !node.position ||
      !node.value || node.value.length >= CODE_HIGHLIGHT_LIMITS.bytes ||
      node.data?.hName || node.data?.hChildren) return undefined;
    // mdast-util-to-hast supplies exactly this final newline for a nonempty code block.
    const bytes = highlightBytes(node.value + '\n');
    if (bytes === undefined || total + bytes > maxBytes) return undefined;
    total += bytes;
    count++;
    const data = node.data ??= {};
    data.hProperties = { ...data.hProperties, dataActiveHighlight: 'python' };
    return undefined;
  });
}

/** Depth-first walk over mdast parents; the visitor may splice and return the next index. */
export function walk(tree: Root, visit: (node: RootContent, parent: Parent, index: number) => number | undefined): void {
  const go = (parent: Parent): void => {
    for (let i = 0; i < parent.children.length;) {
      const node = parent.children[i]!;
      const next = visit(node, parent, i);
      if (next !== undefined) { i = next; continue; }
      if ('children' in node) go(node as Parent);
      i++;
    }
  };
  go(tree);
}
