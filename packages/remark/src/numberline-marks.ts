import type { Result } from '@vchernoy/calc';
import type { RootContent } from 'mdast';
import type { LeafDirective } from 'mdast-util-directive';
import { readColor, type ChartProblem } from './chart-items.js';
import type { ControlLabelFn, LiveAttrFn } from './directive-context.js';
import { MAX_MARKS } from './numberline-drawing.js';

/** The options of each mark that hold its values, in the order of `expressions` and `results`. */
const VALUE_OPTIONS = { point: ['value'], range: ['from', 'to'] } as const;
type MarkKind = keyof typeof VALUE_OPTIONS;

/** A ::point or ::range line with its values now. `name` is how messages call it: `point "Guess"`. */
export type NumberlineMark = { kind: MarkKind; name: string; label: string; expressions: string[]; results: Result[]; color: number; node: LeafDirective };
/** What the lines of a number line need to be read. */
export type MarkContext = { controlLabel: ControlLabelFn; liveAttribute: LiveAttrFn };

/** Reads the ::point[Label]{value=expr color=N} and ::range[Label]{from=expr to=expr color=N} lines of a number line. A problem in one is at that line. */
export function readMarks(lines: readonly RootContent[], shown: boolean, ctx: MarkContext): NumberlineMark[] | ChartProblem {
  if (!lines.length || lines.length > MAX_MARKS) return { problem: `numberline needs 1 to ${MAX_MARKS} points or ranges` };
  const marks: NumberlineMark[] = [];
  for (const line of lines) {
    if (line.type !== 'leafDirective' || (line.name !== 'point' && line.name !== 'range')) return { problem: 'numberline children must be ::point[label]{value=…} or ::range[label]{from=… to=…}', where: line };
    const points = marks.filter(mark => mark.kind === 'point').length;
    // Points cycle colors 1 to 7, so none matches a range's 8.
    const mark = readMark(line, line.name, line.name === 'point' ? (points % 7) + 1 : 8, shown, ctx);
    if (typeof mark === 'string') return { problem: mark, where: line };
    marks.push(mark);
  }
  return marks;
}

/** Reads one line, or gives a message. In a hidden number line an invalid value is kept: the runtime reports it when the line is shown. */
function readMark(node: LeafDirective, kind: MarkKind, color: number, shown: boolean, ctx: MarkContext): NumberlineMark | string {
  const attrs = node.attributes ?? {};
  const keys: readonly string[] = VALUE_OPTIONS[kind];
  if (Object.keys(attrs).some(key => key !== 'color' && !keys.includes(key))) return `a ${kind} accepts only ${keys.join(', ')} and color`;
  const explicit = readColor(attrs.color, kind);
  if (typeof explicit === 'string') return explicit;
  const label = ctx.controlLabel(node).trim();
  if (!label) return `each ${kind} needs a nonempty bracket label`;
  const mark: NumberlineMark = { kind, name: `${kind} "${label}"`, label, expressions: [], results: [], color: explicit ?? color, node };
  for (const key of keys) {
    const compiled = ctx.liveAttribute(attrs[key], `${mark.name} ${key}`);
    const expression = attrs[key]?.trim();
    if (typeof compiled === 'string' && (shown || !expression)) return compiled;
    mark.expressions.push(expression!);
    mark.results.push(shown && typeof compiled !== 'string' ? compiled.evaluate() : { kind: 'value', value: 0 });
  }
  return mark;
}

/** The first mark that has no finite value now. It leaves the number line without a drawing. */
export function failedMark(marks: readonly NumberlineMark[]): { mark: NumberlineMark; message: string } | undefined {
  for (const mark of marks) {
    const bad = mark.results.find(result => result.kind === 'error' || !Number.isFinite(result.value));
    if (bad) return { mark, message: bad.kind === 'error' ? bad.message : 'a value must be a finite number' };
  }
  return undefined;
}
