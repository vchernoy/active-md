import { DEFAULT_LIMITS, structuredInputsRead, type Limits, type Program } from '@vchernoy/calc';
import type { Session } from './directive-context.js';

/** Constant control attributes and label dependencies use the document's original evaluator/state (#775). */
export type ControlExpressionContext = {
  program: Program;
  session: Session;
  options: { limits?: Limits };
  inputDependent: ReadonlySet<string>;
};

export function createControlExpressions(ctx: ControlExpressionContext) {
  const { program, session, options, inputDependent } = ctx;
  /**
   * Whether an expression reads an input: directly, through a definition, through a computed array (only `deps`
   * sees those) or as an array inside a record input. A computed array counts as a whole, so an element that
   * happens to be constant in an array that reads an input is refused too.
   */
  function readsInput(compiled: { deps: ReadonlySet<string>; sourceDeps: ReadonlySet<string> }): boolean {
    const deps = [...compiled.sourceDeps, ...compiled.deps];
    return deps.some(name => inputDependent.has(name)) || structuredInputsRead(program, deps).length > 0;
  }

  function constantControlValue(raw: string, field: string): number | string {
    // Number(' ') is 0: a chart would have a scale that nobody asked for (#888).
    if (!raw.trim()) return `${field} needs a finite numeric constant (it is blank)`;
    // Preserve the directive grammar's existing finite literal spellings.
    const literal = Number(raw);
    if (Number.isFinite(literal)) return literal;
    if (raw.length > (options.limits ?? DEFAULT_LIMITS).maxSourceLength) return `${field} expression exceeds the calc source limit`;
    const compiled = session.compile(raw, 'control-attribute');
    const diagnostic = compiled.diagnostics[0];
    if (diagnostic) return `${field} needs a finite numeric constant (${diagnostic.message})`;
    if (compiled.constant !== undefined) return compiled.constant;
    if (!compiled.deps.size) {
      const result = compiled.evaluate();
      if (result.kind === 'error') return `${field} needs a finite numeric constant (${result.message})`;
    }
    return `${field} needs a finite numeric constant proven within calc limits`;
  }

  return { readsInput, constantControlValue };
}
