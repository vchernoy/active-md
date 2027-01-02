import { suggestion } from '@vchernoy/calc';
import type { VFile } from 'vfile';
import type { Directive, Place } from './directive-context.js';
import { CONTAINER_NAMES, LEAF_NAMES, TEXT_NAMES } from './directive-names.js';

type ReportWarning = (message: string, place: Place) => void;

const RENDERER_ATTRS = new Set([
  'input', 'value', 'format', 'prefix', 'suffix', 'good', 'bad',
  'min', 'max', 'step', 'from', 'to', 'by', 'rows', 'until', 'limit', 'every',
  'quiz', 'tolerance', 'sort', 'label', 'labels', 'colors', 'color', 'direction', 'stack', 'unit',
  'filled', 'disabled', 'apply', 'multiple', 'size', 'options', 'output', 'help', 'guard',
]);
const BOUNDARY_BEFORE = /[\p{L}\p{N}_)\]"'`}\\]/u;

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
