import { namesRead } from './free-names.js';
import { authored, callName } from './internal-names.js';
import type { Len, Num } from './length-values.js';
import type { Expr, ExprOf } from './types.js';

/** What the checks of the length analysis say. */

const PRECEDENCE: Readonly<Record<string, number>> = { '+': 1, '-': 1, '*': 2, '/': 2 };
/** What `show` can't write shortly. */
const HIDDEN = '…';
/** A short text for an expression in a message: names, numbers and simple arithmetic; otherwise "…". */
export function show(e: Expr, depth = 0): string {
  if (depth > 3) return HIDDEN;
  const inside = (x: Expr): string => show(x, depth + 1);
  /** An operand, in parentheses when it is an operation that binds less than `least`. */
  const operand = (x: Expr, least: number): string => (x.kind === 'bin' && (PRECEDENCE[x.op] ?? least) < least ? `(${inside(x)})` : inside(x));
  switch (e.kind) {
    case 'num': return `${e.value}`;
    // As its author wrote it, without the prefix a module adds inside (#664).
    case 'ref': case 'arrayRef': return authored(e.name) ?? HIDDEN;
    case 'neg': return `-${e.arg.kind === 'neg' ? `(${inside(e.arg)})` : operand(e.arg, 2)}`;
    case 'field': return `${inside(e.of)}.${e.name}`;
    case 'index': return `${inside(e.of)}[${inside(e.index)}]`;
    case 'bin': {
      const binds = PRECEDENCE[e.op];
      return binds ? `${operand(e.left, binds)} ${e.op} ${operand(e.right, binds + 1)}` : HIDDEN;
    }
    case 'call': {
      const first = e.authored?.hidden ?? 0;
      return `${callName(e)}(${e.args.length === first + 1 && reads(e, first) ? inside(e.args[first]!) : HIDDEN})`;
    }
    default: return HIDDEN;
  }
}
/** Whether the function reads its argument `i`. If not, the simplifier has put a 0 there. */
const reads = ({ target }: ExprOf<'call'>, i: number): boolean => !target || namesRead(target.body).has(target.binders[i]!);
/** An array in a message: undefined when it has no short text. */
function shown(e: Expr): string | undefined {
  const text = show(e);
  return text.includes(HIDDEN) ? undefined : text;
}
const UNNAMED = 'the array';
/** The array that `e` reads, and the read itself. */
function parts(e: ExprOf<'index'>): { array: string; read: string } {
  const array = shown(e.of);
  return array === undefined ? { array: UNNAMED, read: 'this index' } : { array, read: `${array}[${show(e.index)}]` };
}

const lengthText = (l: Len): string => l.min === l.max
  ? l.max === 0 ? 'no elements' : `${l.max} element${l.max === 1 ? '' : 's'} (indexes 0 to ${l.max - 1})`
  : `${l.min} to ${l.max} elements`;
const rangeText = (lo: number, hi: number): string => (lo === hi ? `${lo}` : `${lo} to ${hi}`);

/** An index that is never a whole number. */
export function neverWhole(e: ExprOf<'index'>, index: number): string {
  const { array, read } = parts(e), unnamed = array === UNNAMED;
  return `${unnamed ? `the index ${index}` : read} never reads an element: an index must be a whole number${e.index.kind === 'num' || unnamed ? '' : ` (it is always ${index})`}`;
}
export function alwaysOutside(e: ExprOf<'index'>, len: Len, i: Num): string {
  const { array, read } = parts(e);
  return len.max === 0 ? `${read} is always outside ${array}, which is always empty`
    : `${read} is always outside ${array}: the index is ${rangeText(i.lo, i.hi)}, and ${array} has ${lengthText(len)}`;
}
export function canBeOutside(e: ExprOf<'index'>, len: Len, i: Num): string {
  const { array, read } = parts(e);
  return `${read} can be outside ${array}: the index is ${rangeText(i.lo, i.hi)}, and ${array} has ${lengthText(len)}`;
}
/** `xs[len(xs) - fromEnd]` of an array that can have fewer elements. */
export function canBeBeforeStart(e: ExprOf<'index'>, len: Len, fromEnd: number): string {
  const { array, read } = parts(e);
  return `${read} can be outside ${array}: ${array} has ${lengthText(len)}, so ${fromEnd === 1 ? `the index is -1 when ${array} is empty` : `the index is negative when ${array} has fewer than ${fromEnd} elements`}`;
}
/** A call, such as `mean(xs)`, that fails when its array is empty. */
export function emptyArray(e: ExprOf<'call'>, always: boolean): string {
  const array = shown(e.args[0]!) ?? UNNAMED, needs = `${e.fn} needs at least one element`;
  if (always) return `${array} is always empty; ${needs}`;
  const fix = !/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(array) ? 'name it and test its len first' : `guard it: if len(${array}) == 0 then none else ${e.fn}(${array})`;
  return `${array} can be empty; ${needs} (${fix})`;
}
