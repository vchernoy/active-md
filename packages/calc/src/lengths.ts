import { MAX_ARRAY_LENGTH } from './builtins.js';
import { type Definition, type Expr, type Program } from './types.js';

/**
 * The lengths an array can have (CALC-NESTED "Lengths"), as far as `rows=` needs them: the smallest
 * and the largest, over every input value in the declared ranges. This is the part of the general
 * analysis built so far; it follows literals, `range(a, b)` with ends known from constants and input
 * ranges, `for` (a filter or a left-out element makes the smallest 0), `scan`, `if` (a constant
 * condition picks its branch, otherwise the union), blocks and array names. Anything else, such
 * as a function result, an array element, a record field, an array input or an input without a
 * range, has no bound: the result is then undefined.
 */
export type LengthRange = { readonly min: number; readonly max: number };

/** A number's possible values: an interval, and when it is affine in the inputs, that form (so `b - a` of related ends is exact). */
type Values = { lo: number; hi: number; lin?: Lin };
/** c + Σ k·input. */
type Lin = { c: number; terms: ReadonlyMap<string, number> };

const COMPARE: Partial<Record<string, (a: number, b: number) => boolean>> = {
  '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b,
  and: (a, b) => a !== 0 && b !== 0, or: (a, b) => a !== 0 || b !== 0,
};

const MAX_DEPTH = 64;
/** Nodes visited per question: the analysis stays cheap; past it, no bound. */
const MAX_VISITS = 10_000;

export function possibleLength(program: Program, e: Expr): LengthRange | undefined {
  const defs = new Map<string, Definition>();
  for (const d of program.definitions) defs.set(d.name, d);
  const arrayInputs = new Set((program.arrayInputs ?? []).map(i => i.name));
  let visits = 0;
  const tick = () => ++visits <= MAX_VISITS;

  const rangeOf = (name: string): { lo: number; hi: number } | undefined => {
    const d = defs.get(name);
    return d?.kind === 'input' && d.range && Number.isFinite(d.range.min) && Number.isFinite(d.range.max) ? { lo: d.range.min, hi: d.range.max } : undefined;
  };
  const span = (l: Lin): { lo: number; hi: number } | undefined => {
    let lo = l.c, hi = l.c;
    for (const [name, k] of l.terms) {
      const r = rangeOf(name);
      if (!r) return undefined;
      lo += k > 0 ? k * r.lo : k * r.hi;
      hi += k > 0 ? k * r.hi : k * r.lo;
    }
    return Number.isFinite(lo) && Number.isFinite(hi) ? { lo, hi } : undefined;
  };
  const lin = (c: number, terms: ReadonlyMap<string, number>): Values | undefined => { const l = { c, terms }; const s = span(l); return s && { ...s, lin: l }; };
  const combine = (a: Lin, b: Lin, sign: 1 | -1): Lin => {
    const terms = new Map(a.terms);
    for (const [name, k] of b.terms) { const v = (terms.get(name) ?? 0) + sign * k; if (v === 0) terms.delete(name); else terms.set(name, v); }
    return { c: a.c + sign * b.c, terms };
  };
  const scale = (a: Lin, k: number): Lin => ({ c: a.c * k, terms: new Map([...a.terms].map(([n, v]) => [n, v * k] as [string, number]).filter(([, v]) => v !== 0)) });
  const hull = (xs: (Values | undefined)[]): Values | undefined => (xs.every(x => x) ? { lo: Math.min(...xs.map(x => x!.lo)), hi: Math.max(...xs.map(x => x!.hi)) } : undefined);
  /** The branches of an `if` that can be taken: a condition that is constant (it reads no input, even through names) picks one. */
  const branches = (e: Extract<Expr, { kind: 'if' }>, locals: ReadonlySet<string>, depth: number): Expr[] => {
    const taken: Expr[] = [];
    for (let i = 0; i < e.args.length - 1; i += 2) {
      const c = values(e.args[i]!, locals, depth + 1);
      const known = c && c.lo === c.hi && (!c.lin || !c.lin.terms.size);
      if (known && c.lo === 0) continue;
      taken.push(e.args[i + 1]!);
      if (known) return taken;
    }
    taken.push(e.args[e.args.length - 1]!);
    return taken;
  };
  const withLocals = (locals: ReadonlySet<string>, names: Iterable<string>) => new Set([...locals, ...names]);

  const values = (e: Expr, locals: ReadonlySet<string>, depth: number): Values | undefined => {
    if (depth > MAX_DEPTH || !tick()) return undefined;
    switch (e.kind) {
      case 'num': return Number.isFinite(e.value) ? { lo: e.value, hi: e.value, lin: { c: e.value, terms: new Map() } } : undefined;
      case 'ref': {
        if (locals.has(e.name)) return undefined;
        const d = defs.get(e.name);
        if (d?.kind === 'input') return lin(0, new Map([[e.name, 1]]));
        return d?.kind === 'value' ? values(d.expr, new Set(), depth + 1) : undefined;
      }
      case 'not': { const a = values(e.arg, locals, depth + 1); if (!a || a.lo !== a.hi || a.lin?.terms.size) return undefined; const r = a.lo === 0 ? 1 : 0; return { lo: r, hi: r, lin: { c: r, terms: new Map() } }; }
      case 'neg': { const a = values(e.arg, locals, depth + 1); return a && (a.lin ? lin(-a.lin.c, scale(a.lin, -1).terms) : { lo: -a.hi, hi: -a.lo }); }
      case 'bin': {
        const a = values(e.left, locals, depth + 1), b = values(e.right, locals, depth + 1);
        if (!a || !b) return undefined;
        // A comparison of two constants (a condition that folds): its 0 or 1.
        const point = (v: Values) => v.lo === v.hi && (!v.lin || !v.lin.terms.size);
        const compare = COMPARE[e.op];
        if (compare) { if (!point(a) || !point(b)) return undefined; const r = compare(a.lo, b.lo) ? 1 : 0; return { lo: r, hi: r, lin: { c: r, terms: new Map() } }; }
        if (e.op !== '+' && e.op !== '-' && e.op !== '*') return undefined;
        if (e.op !== '*') {
          if (a.lin && b.lin) { const l = combine(a.lin, b.lin, e.op === '+' ? 1 : -1); return lin(l.c, l.terms); }
          return e.op === '+' ? { lo: a.lo + b.lo, hi: a.hi + b.hi } : { lo: a.lo - b.hi, hi: a.hi - b.lo };
        }
        const k = a.lo === a.hi ? a.lo : b.lo === b.hi ? b.lo : undefined;
        const other = a.lo === a.hi ? b : a;
        if (k !== undefined && other.lin) { const l = scale(other.lin, k); return lin(l.c, l.terms); }
        const ps = [a.lo * b.lo, a.lo * b.hi, a.hi * b.lo, a.hi * b.hi];
        return ps.every(Number.isFinite) ? { lo: Math.min(...ps), hi: Math.max(...ps) } : undefined;
      }
      case 'call': {
        if (e.target) return undefined;
        const args = e.args.map(a => values(a, locals, depth + 1));
        if (!args.length || args.some(a => !a)) return undefined;
        const xs = args as Values[];
        if ((e.fn === 'min' || e.fn === 'max') && xs.length >= 2) {
          const pick = e.fn === 'min' ? Math.min : Math.max;
          return { lo: pick(...xs.map(x => x.lo)), hi: pick(...xs.map(x => x.hi)) };
        }
        if ((e.fn === 'floor' || e.fn === 'ceil') && xs.length === 1) { const f = Math[e.fn]; return { lo: f(xs[0]!.lo), hi: f(xs[0]!.hi) }; }
        if (e.fn === 'round' && xs.length === 1) return { lo: Math.round(xs[0]!.lo), hi: Math.round(xs[0]!.hi) };
        return undefined;
      }
      case 'if': return hull(branches(e, locals, depth).map(b => values(b, locals, depth + 1)));
      case 'block': return values(e.result, withLocals(locals, e.defs.map(d => d.name)), depth + 1);
      default: return undefined;
    }
  };

  const length = (e: Expr, locals: ReadonlySet<string>, depth: number): LengthRange | undefined => {
    if (depth > MAX_DEPTH || !tick()) return undefined;
    switch (e.kind) {
      case 'array': return { min: e.items.length, max: e.items.length };
      case 'call': {
        if (e.target || e.fn !== 'range' || e.args.length !== 2) return undefined;
        const a = values(e.args[0]!, locals, depth + 1), b = values(e.args[1]!, locals, depth + 1);
        if (!a || !b) return undefined;
        // range(a, b) has b - a + 1 elements (none when b < a); a range past MAX_ARRAY_LENGTH is an error, not rows.
        const d = a.lin && b.lin ? span(combine(b.lin, a.lin, -1)) : { lo: b.lo - a.hi, hi: b.hi - a.lo };
        if (!d) return undefined;
        const clamp = (n: number) => Math.min(MAX_ARRAY_LENGTH, Math.max(0, Math.floor(n) + 1));
        return { min: clamp(Math.ceil(d.lo)), max: clamp(d.hi) };
      }
      case 'for': {
        const source = length(e.source, locals, depth + 1);
        if (!source) return undefined;
        return e.filter || leavesOut(e.body) ? { min: 0, max: source.max } : source;
      }
      case 'loop': return e.mode === 'scan' ? length(e.over, locals, depth + 1) : undefined;
      case 'arrayRef': return e.cell.expr ? length(e.cell.expr, new Set(), depth + 1) : undefined;
      case 'ref': {
        if (locals.has(e.name)) return undefined;
        // An array input holds what its checkbox group offers, which calc doesn't see: up to MAX_ARRAY_INPUT_LENGTH
        // members is too loose to warn about a limit, so it has no bound here.
        if (arrayInputs.has(e.name)) return undefined;
        const array = program.arrays?.get(e.name);
        return array && !(array.kind === 'ref' && array.name === e.name) ? length(array, new Set(), depth + 1) : undefined;
      }
      case 'if': {
        const ls = branches(e, locals, depth).map(b => length(b, locals, depth + 1));
        return ls.every(l => l) ? { min: Math.min(...ls.map(l => l!.min)), max: Math.max(...ls.map(l => l!.max)) } : undefined;
      }
      case 'block': return length(e.result, withLocals(locals, e.defs.map(d => d.name)), depth + 1);
      default: return undefined;
    }
  };

  return length(e, new Set(), 0);
}

/** Whether a `for` body can leave its element out (#396): a skip in a tail position. */
function leavesOut(e: Expr): boolean {
  if (e.kind === 'skip') return true;
  if (e.kind === 'if') return e.args.some((a, i) => (i % 2 === 1 || i === e.args.length - 1) && leavesOut(a));
  if (e.kind === 'block') return leavesOut(e.result);
  return false;
}
