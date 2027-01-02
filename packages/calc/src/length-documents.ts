import { constant } from './builtins.js';
import { arrayInputValue, inputValue } from './length-inputs.js';
import type { Nesting } from './length-nesting.js';
import type { Analysis } from './length-rule.js';
import type { Place } from './length-scope.js';
import { point, str, type Value } from './length-values.js';
import type { Work } from './length-work.js';
import type { World } from './length-world.js';
import type { Expr } from './types.js';

/** Document names analysed one inside another (each in document scope) before the chain is cut. */
const MAX_CHAIN = 100;

/** What the length analysis knows of document names: each is analysed once, in document scope (`root`). */
export class DocumentLengths {
  /** What is found of each name; null when that is nothing, and while it is being analysed. */
  private readonly found = new Map<string, Value | null>();
  /** Names being analysed, each read by the one before. */
  private chain = 0;

  constructor(private readonly world: World, private readonly value: Analysis['value'], private readonly nesting: Nesting, private readonly work: Work, private readonly root: Place) {}

  /** A document name read by an expression, or asked for. */
  read(name: string): Value | undefined {
    const found = this.found.get(name);
    if (found !== undefined) return found ?? undefined;
    // A long chain of names not analysed yet nests one analysis in another: past a bound, unknown (not remembered).
    if (this.chain >= MAX_CHAIN) return undefined;
    const chain = this.chain;
    return this.nesting.remembered(() => this.analyse(name), () => {
      // From the entry point, but as deep in the chain of names as it is here, so the chain is cut where it would be.
      const outer = this.chain;
      this.chain = chain;
      try { this.read(name); } finally { this.chain = outer; }
    });
  }

  /** Whether the analysis has the expression of a document array. The simplifier's has none: there it is in each reference. */
  hasArray(name: string): boolean { return this.world.array(name) !== undefined; }
  /** A document array whose expression a reference to it gave. */
  referred(name: string, expr: Expr): Value | undefined {
    const found = this.found.get(name);
    if (found !== undefined) return found ?? undefined;
    return this.nesting.remembered(() => {
      const v = this.value(expr, { ...this.root, owner: name });
      if (!this.isUnfinished(v)) this.found.set(name, v ?? null);
      return v;
    }, () => { this.referred(name, expr); });
  }

  /** Nothing is known because the analysis ran out of budget. That is not remembered as a result. */
  private isUnfinished(v: Value | undefined): boolean { return v === undefined && this.work.isSpent(); }

  private analyse(name: string): Value | undefined {
    this.chain++;
    this.found.set(name, null);
    try {
      const { expr, known } = this.meaning(name);
      const v = expr ? this.value(expr, { ...this.root, owner: name }) : known;
      if (this.isUnfinished(v)) this.found.delete(name);
      else this.found.set(name, v ?? null);
      return v;
    } catch (e) {
      // Nor is an abandoned one.
      this.found.delete(name);
      throw e;
    } finally { this.chain--; }
  }

  /** What a name stands for: an expression to analyse, or what is known without one. */
  private meaning(name: string): { readonly expr?: Expr; readonly known?: Value } {
    const input = this.world.input(name);
    if (input) return { known: inputValue(name, input) };
    const arrayInput = this.world.arrayInput(name);
    if (arrayInput) return { known: arrayInputValue(name, arrayInput) };
    const given = this.world.value(name) ?? this.world.array(name) ?? constant(name);
    if (typeof given === 'number') return { known: point(given) };
    if (typeof given === 'string') return { known: str(true) };
    return given ? { expr: given } : {};
  }
}
