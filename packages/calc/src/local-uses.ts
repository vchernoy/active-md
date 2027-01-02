/**
 * The warnings about block locals that nothing reads. One block of the source can be in several expressions, such as the
 * flattened fields of a record (#325), and so can a value of a calculator, in each helper that reads it. A use in any copy
 * counts, and a local that none of them reads is warned about once.
 */
import { ownName } from './internal-names.js';
import type { RefContext } from './references.js';
import type { Diagnostic, Span } from './types.js';

/** One place in the source, as a key. */
export const spanKey = (span: Span): string => JSON.stringify([span.block, span.start, span.end]);

export type LocalUses = {
  /**
   * What `collectRefs` tells about the locals in the definition of `name`. `params`: where the function's parameter patterns
   * write their names (#809). Those are locals of its body, but the author wrote them as parameters, so an unused one is
   * warned about as such.
   */
  of(name: string, params?: readonly Span[]): Pick<RefContext, 'onLocalUse' | 'onUnusedLocal'>;
  /** One copy has an error, so nobody checks which of its locals it reads: no copy of them is warned about. */
  unchecked(locals: readonly Span[]): void;
  /** The reported warnings about locals that another copy does read. */
  withdrawn(): ReadonlySet<Diagnostic>;
};

export function createLocalUses(report: (warning: Diagnostic) => void): LocalUses {
  const used = new Set<string>();
  const unused = new Map<string, Diagnostic>();
  return {
    of: (name, params) => ({
      onLocalUse(span) { used.add(spanKey(span)); },
      onUnusedLocal(warning) {
        const key = spanKey(warning.span);
        if (unused.has(key)) return;
        const param = params?.some(s => spanKey(s) === key) ? /^the local "([^"]+)"/.exec(warning.message)?.[1] : undefined;
        const diagnostic = { ...warning, ...(param !== undefined ? { message: `the parameter "${param}" is not used by ${ownName(name)}` } : {}), name };
        unused.set(key, diagnostic);
        report(diagnostic);
      },
    }),
    unchecked(locals) { for (const span of locals) used.add(spanKey(span)); },
    withdrawn: () => new Set([...unused].filter(([key]) => used.has(key)).map(([, warning]) => warning)),
  };
}
