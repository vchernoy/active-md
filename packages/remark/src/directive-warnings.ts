import { suggestion } from '@vchernoy/calc';
import type { Parent, Root, RootContent } from 'mdast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { startsLine } from './directive-text.js';
import { SHAPE_ARGS } from './shape-sizes.js';
import { createSourcePlaces } from './source-places.js';

type Directive = TextDirective | LeafDirective | ContainerDirective;
type ReportWarning = (message: string, place: { line: number; column: number } | undefined) => void;

const TEXT_NAMES = new Set(['input', 'edit', 'slider', 'checkbox', 'value', 'mark', 'answer', 'meter']);
const LEAF_NAMES = new Set([
  'edit', 'slider', 'checkbox', 'meter', 'grid', 'button', 'option', 'choice', 'quiz-submit',
  'slice', 'bar', 'segment', 'col', 'series', 'point', 'range', 'node', 'edge',
  ...Object.keys(SHAPE_ARGS),
]);
const PROSE_CONTAINERS = new Set([
  'when', 'details', 'note', 'tip', 'warning', 'danger', 'important', 'exercise', 'question', 'controls',
]);
const CONTAINER_NAMES = new Set([
  'when', 'pie', 'bars', 'table', 'line', 'flow', 'numberline',
  'checkboxes', 'controls', 'checkbox', 'select', 'radio', 'details', 'answer', 'question',
  'note', 'tip', 'warning', 'danger', 'important', 'exercise',
]);
const ALL_KNOWN = new Set([...TEXT_NAMES, ...LEAF_NAMES, ...CONTAINER_NAMES]);
const RENDERER_ATTRS = new Set([
  'input', 'value', 'format', 'prefix', 'suffix', 'good', 'bad',
  'min', 'max', 'step', 'from', 'to', 'by', 'rows', 'until', 'limit', 'every',
  'quiz', 'tolerance', 'sort', 'label', 'labels', 'colors', 'color', 'direction', 'stack', 'unit',
  'filled', 'disabled', 'apply', 'multiple', 'size', 'options', 'output', 'help', 'guard',
]);

const MAX_WARNINGS = 50;
const BOUNDARY_BEFORE = /[\p{L}\p{N}_)\]"'`}\\]/u;
/** An opener with a label, or a `:::when` with attributes in place of its condition. */
const MISPLACED_BLOCK = /(?<![\w:`\\]|&#58;|&#x3a;|&colon;)(:{2,})(?:([a-z][a-z0-9_-]*)\[|(when)\{)/gi;
const FAILED_WHEN = /^:{3,}when[[{]$/;
const PROSE_TEMPLATE = /(?<![\\`])\{\{([^}\r\n]{1,120})\}\}/g;

function warn(file: VFile, message: string, line: number, column: number): void {
  const m = file.message(message, { place: { line, column } });
  m.source = 'active-md';
  m.ruleId = 'warning';
}

/**
 * Warn when an unknown directive is likely a typo or carries ActiveMD attributes (#771),
 * without flagging ordinary prose like "Note:this", "10:30", or `"quoted":foo[bar]`.
 */
export function warnUnknownDirective(node: Directive, file: VFile, report: ReportWarning): void {
  const source = String(file.value);
  const startOffset = node.position?.start.offset;
  if (node.type === 'textDirective') {
    if (startOffset === undefined) return;
    const before = startOffset > 0 ? source[startOffset - 1] ?? '' : '';
    if (before && BOUNDARY_BEFORE.test(before)) return;
  }
  const attrs = Object.keys(node.attributes ?? {});
  const knownAttr = attrs.find(key => RENDERER_ATTRS.has(key));
  const raw = startOffset !== undefined && node.position?.end.offset !== undefined
    ? source.slice(startOffset, node.position.end.offset) : '';
  const hasSyntax = node.type !== 'textDirective' || attrs.length > 0 || raw.includes('[') || node.children.length > 0;
  if (!hasSyntax) return;

  const known = node.type === 'textDirective' ? TEXT_NAMES
    : node.type === 'leafDirective' ? LEAF_NAMES : CONTAINER_NAMES;
  if (known.has(node.name)) return;
  const hint = node.name.length >= 3 ? suggestion(node.name, known) : '';
  if (!hint && !knownAttr) return;

  const kind = node.type === 'textDirective' ? 'directive'
    : node.type === 'leafDirective' ? 'leaf directive' : 'container directive';
  const place = node.position ? { line: node.position.start.line, column: node.position.start.column } : undefined;
  if (hint) {
    report(`unknown ${kind} "${node.name}"${hint}`, place);
  } else {
    report(`unknown ${kind} "${node.name}" has ActiveMD attribute "${knownAttr}"; check the spelling`, place);
  }
}

/**
 * Warn on misplaced `::name[` / `:::name[` in the middle of prose and on `{{...}}`
 * outside math/code spans, including inside prose containers like `:::note` or `:::when` (#771).
 */
export function warnProseDirectives(tree: Root, file: VFile): void {
  const source = String(file.value);
  const placeOf = createSourcePlaces(source);
  let remaining = MAX_WARNINGS;

  const skip = (node: RootContent): boolean =>
    node.type === 'code' || node.type === 'inlineCode' || node.type === 'math' || node.type === 'inlineMath'
    || node.type === 'textDirective' || node.type === 'leafDirective' || node.type === 'html'
    || (node.type === 'paragraph' && node.data?.directiveLabel === true)
    || (node.type === 'containerDirective' && !PROSE_CONTAINERS.has(node.name));

  /** `opensBlock`: a block can start where the text does, also after the mark of a list or a footnote. */
  function warnMisplaced(start: number, end: number, opensBlock: boolean): void {
    for (const { 0: found, 1: colons = '', 2: known, 3: when = '', index } of source.slice(start, end).matchAll(MISPLACED_BLOCK)) {
      if (remaining <= 0) return;
      const name = known ?? when;
      if (!ALL_KNOWN.has(name.toLowerCase())) continue;
      const { line, column } = placeOf(start + index);
      // At the start of a line (with optional blockquote markers/spaces) it is a block opener, not mid-sentence prose.
      if (/^[ \t>]*$/.test(source.slice(start + index - column + 1, start + index))) continue;
      // So is a :::when at the start of a list item. It has a hint of its own (failed-when.ts).
      if (opensBlock && index === 0 && FAILED_WHEN.test(found)) continue;
      const hint = colons === '::' && TEXT_NAMES.has(name.toLowerCase()) ? ` or use :${name.toLowerCase()} inline` : '';
      warn(file, `misplaced ${colons}${name} in prose; put block directives at the start of a line${hint}`, line, column);
      remaining--;
    }
  }

  function warnTemplates(text: string, { line, column }: { line: number; column: number }): void {
    for (const { 1: inner = '', index } of text.matchAll(PROSE_TEMPLATE)) {
      if (remaining <= 0) return;
      const before = text.slice(0, index).split('\n'), expr = inner.trim();
      const col = before.length === 1 ? column + index : before.at(-1)!.length + 1;
      warn(file, `{{${expr}}} in prose is shown as literal text; use :value[${expr}] outside math`, line + before.length - 1, col);
      remaining--;
    }
  }

  const visit = (parent: Parent, container?: Parent, inEmphasis = false): void => {
    for (const [i, node] of parent.children.entries()) {
      if (remaining <= 0) return;
      if (skip(node)) continue;
      if (node.type === 'text' && node.position) {
        const { start, end } = node.position;
        // In the source an escape (`\:`) is still there, and the spaces that Markdown drops at the end of a line.
        if (!inEmphasis && start.offset !== undefined && end.offset !== undefined) {
          const opensBlock = parent.type === 'paragraph' && startsLine(parent.children[i - 1], parent, container, source[start.offset - 1]);
          warnMisplaced(start.offset, end.offset, opensBlock);
        }
        warnTemplates(node.value, start);
      } else if ('children' in node) visit(node as Parent, parent, inEmphasis || node.type === 'emphasis');
    }
  };
  visit(tree);
}
