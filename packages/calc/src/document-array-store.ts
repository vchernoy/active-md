import { plainArraySize } from './array-size.js';
import type { Cost } from './budget.js';
import type { Expr } from './types.js';
import type { Value } from './values.js';

/** What a pass evaluates once for all that read it: a document array, by its name, or a record fold (#482), by the key that its readers share. */
export type Shared = string | object;
/** The first read of `key` by another array or fold: the expression that this one has for it, and how deep in it that is. */
export type Read = { readonly key: Shared; readonly expr: Expr; readonly depth: number };
/** What evaluating an array or a fold takes by itself, without the arrays and folds that it reads. `reads`: these, in order. */
export type OwnCost = Cost & { readonly reads: readonly Read[] };
/** What an array or a fold takes with all that it reads, each once. `parts`: itself and these. */
export type Price = Cost & { readonly parts: readonly Shared[] };

/** Default cap on elements held in one session's cross-cell document array store (#481). */
export const MAX_STORED_ARRAY_ELEMENTS = 50_000;
/** Default cap on string bytes (2 bytes per UTF-16 code unit) held in one session's array store (#481). */
export const MAX_STORED_ARRAY_BYTES = 1_000_000;

/**
 * Session-level store for computed document arrays shared across settled read evaluations (#481). An array's value is
 * kept by its name. Costs are kept by expression: the one as written and the simplified one give the same value, but
 * don't take the same steps and nesting (#925).
 */
export class DocumentArrayStore {
  private readonly values = new Map<Shared, Value>();
  private readonly costs = new Map<Expr, OwnCost & { /** For a pass that has paid for none of it. */ price?: Price }>();
  private elements = 0;
  private bytes = 0;

  constructor(
    private readonly maxElements = MAX_STORED_ARRAY_ELEMENTS,
    private readonly maxBytes = MAX_STORED_ARRAY_BYTES,
  ) {}

  get(name: Shared): Value | undefined { return this.values.get(name); }
  has(name: string): boolean { return this.values.has(name); }
  cost(expr: Expr): OwnCost | undefined { return this.costs.get(expr); }
  setCost(expr: Expr, cost: OwnCost): void { this.costs.set(expr, cost); }
  remaining(): number { return this.maxElements - this.elements; }
  remainingBytes(): number { return this.maxBytes - this.bytes; }

  /** Keeps a plain array if there is room for it. Gives whether the store has it. */
  set(name: string, value: Value): boolean {
    if (this.values.has(name)) return true;
    const size = plainArraySize(value, this.remaining(), this.remainingBytes());
    if (!size) return false;
    this.values.set(name, value);
    this.elements += size.elements;
    this.bytes += size.bytes;
    return true;
  }

  /** What evaluating `key` takes a pass that has `paid` for some of what it reads. Undefined if a cost in it isn't known. */
  price(key: Shared, expr: Expr, paid: ReadonlySet<Shared>): Price | undefined {
    const root = this.costs.get(expr);
    if (root?.price && !root.price.parts.some(part => paid.has(part))) return root.price;
    const seen = new Set<Shared>(), todo: Read[] = [{ key, expr, depth: 0 }], depths = [0];
    // Known prices are used until one has a part that is counted or paid for already: asking each after that took longer than the walk.
    let steps = 0, work = 0, peakDepth = 0, whole = true, apart = !root?.price;
    // In the order in which an evaluation gets to them, as each nests where it is read first.
    for (let read = todo.pop(); read; read = todo.pop()) {
      const depth = depths.pop()! + read.depth;
      if (seen.has(read.key)) continue;
      if (paid.has(read.key)) { whole = false; continue; }
      const own = this.costs.get(read.expr);
      if (!own) return undefined;
      apart &&= !own.price?.parts.some(part => paid.has(part) || seen.has(part));
      const known = apart ? own.price : undefined, cost = known ?? own;
      steps += cost.steps;
      work += cost.work;
      peakDepth = Math.max(peakDepth, depth + cost.peakDepth);
      if (known) { for (const part of known.parts) seen.add(part); continue; }
      seen.add(read.key);
      for (let i = own.reads.length; i--;) {
        todo.push(own.reads[i]!);
        depths.push(depth);
      }
    }
    const price = { steps, work, peakDepth, parts: [...seen] };
    if (whole) root!.price = price;
    return price;
  }

  clear(): void {
    this.values.clear();
    this.costs.clear();
    this.elements = 0;
    this.bytes = 0;
  }
}
