/** Checks the names and calls in the expressions of one statement against the definitions above it, and collects what is wrong. */
import { constant } from './builtins.js';
import { checkCalls, checkNesting } from './calls.js';
import { shownName } from './internal-names.js';
import { lineNote } from './line-names.js';
import { collectRefs, functionAsValue, unknownName, type Call, type DefinedNames, type RefContext, type Scope } from './references.js';
import type { Diagnostic, Expr, Span } from './types.js';

/** The names an expression reads and the functions it calls. */
export type Reads = { readonly refs: ReadonlyMap<string, Span>; readonly calls: readonly Call[] };

export class StatementCheck {
  /** The errors so far. The caller adds those it finds itself. */
  readonly problems: Diagnostic[] = [];
  readonly warnings: Diagnostic[] = [];

  /** `name`: the name that the statement defines. `locals`: the block locals seen so far, for the hint on an unknown name. */
  constructor(private readonly name: string, private readonly defined: DefinedNames, private readonly locals: Map<string, Span>) {}

  /** What `expr` reads, with the calls to built-ins and the scopes inside it checked. `scope`: the parameters of a function whose body it is. */
  read(expr: Expr, uses?: Pick<RefContext, 'onLocalUse' | 'onUnusedLocal'>, scope?: Scope): Reads {
    const refs = new Map<string, Span>(), calls: Call[] = [];
    const { lines } = this.defined;
    collectRefs(expr, refs, this.problems, { warnings: this.warnings, locals: this.locals, calls, ...(lines ? { lines } : {}), ...uses, ...(scope ? { scope } : {}) });
    return { refs, calls };
  }

  checkNames({ refs }: Reads): void {
    for (const [ref, span] of refs) this.checkName(ref, span, this.defined.names.get(ref)?.kind === 'function');
  }

  /** The same for the names in an array, where the name of a function is not reported. */
  checkArrayNames({ refs }: Reads): void {
    for (const [ref, span] of refs) this.checkName(ref, span, false);
  }

  /** `inFunction`: the calls are in the body of a function, which can't call itself. */
  checkCalls({ calls }: Reads, inFunction = false): void {
    checkCalls(calls, this.defined, this.problems, inFunction ? this.name : undefined);
  }

  /** `bound`: an expression with its calls linked. Skipped after an error. */
  checkNesting(bound: Expr, { calls }: Reads): void {
    if (!this.problems.length) checkNesting(bound, calls, this.problems);
  }

  private checkName(ref: string, span: Span, isFunction: boolean): void {
    const { names, firstAt, lines } = this.defined;
    if (names.has(ref) && !isFunction) return;
    const later = firstAt?.get(ref);
    if (!isFunction && !later && constant(ref) !== undefined) return;
    this.problems.push({ severity: 'error', span, message: isFunction ? functionAsValue(ref)
      : ref === this.name ? `"${shownName(ref)}" can't refer to itself`
      : later ? `"${shownName(ref)}" is used before it is defined${lineNote(later, span, lines)}` : unknownName(ref, span, this.locals, this.defined) });
  }
}
