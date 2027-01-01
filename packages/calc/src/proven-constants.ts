/** Which names a prepared program proves constant, and, for an expression that must be constant, what makes it live. */
import { authored, fullName } from './internal-names.js';
import { collectRefs } from './references.js';
import type { Definition, Expr, NameInfo, ScalarResult, Span } from './types.js';

/** The value of a definition that is a constant; undefined for a live one and for a name that is no number or string. */
export function provenConstant(name: string, names: ReadonlyMap<string, NameInfo>, definitions: readonly Definition[]): ScalarResult | undefined {
  const info = names.get(name);
  const d = info && info.index >= 0 ? definitions[info.index] : undefined;
  if (d?.kind !== 'value') return undefined;
  return d.expr.kind === 'num' ? { kind: 'value', value: d.expr.value } : d.expr.kind === 'str' ? { kind: 'string', value: d.expr.value }
    : d.expr.kind === 'none' ? { kind: 'none' } : undefined;
}

/**
 * Why input metadata isn't a constant: name the input it depends on (and the block local it goes
 * through, #217), or the live name, before falling back to the general message. `modules`: see `Program.modules`.
 */
export function notConstant(role: string, deps: ReadonlySet<string>, expr: Expr, names: ReadonlyMap<string, NameInfo>, definitions: readonly Definition[], modules?: readonly string[]): string {
  const input = [...deps].find(d => names.get(d)?.kind === 'input');
  if (input) {
    const local = throughLocal(expr, input);
    return `the ${role} depends on input "${input}"${local ? ` through "${local}"` : ''}; input metadata must be a constant`;
  }
  const live = [...deps][0];
  if (live) {
    // Name the input behind the live value too, through the simplified dependencies so a discarded branch is never blamed.
    const cause = inputBehind(live, names, definitions);
    return `the ${role} depends on "${fullName(live, modules)}"${cause ? `, which depends on input "${cause}"` : ', which is not a proven constant'}; input metadata must be a constant`;
  }
  return 'input metadata needs a finite numeric constant proven within calc limits';
}

/** An input that `name` depends on, directly or through other definitions; iterative and visits each name once. */
export function inputBehind(name: string, names: ReadonlyMap<string, NameInfo>, definitions: readonly Definition[]): string | undefined {
  const seen = new Set<string>([name]);
  const queue = [name];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const info = names.get(next);
    if (info?.kind === 'input') return next;
    const def = info && info.index >= 0 ? definitions[info.index] : undefined;
    for (const dep of def?.deps ?? []) if (!seen.has(dep)) { seen.add(dep); queue.push(dep); }
  }
  return undefined;
}

/** The first block local whose own expression reads `name` directly, as its author wrote it; undefined for a hidden one. */
function throughLocal(expr: Expr, name: string): string | undefined {
  const reads = (e: Expr): boolean => {
    const refs = new Map<string, Span>();
    collectRefs(e, refs, []);
    return refs.has(name);
  };
  const find = (e: Expr): string | undefined => {
    if (e.kind === 'block') {
      for (const d of e.defs) if (reads(d.expr)) return find(d.expr) ?? authored(d.name);
      return find(e.result);
    }
    for (const c of e.kind === 'bin' || e.kind === 'coalesce' ? [e.left, e.right] : e.kind === 'neg' || e.kind === 'not' ? [e.arg] : e.kind === 'if' || e.kind === 'call' ? e.args : []) {
      const found = find(c);
      if (found) return found;
    }
    return undefined;
  };
  return find(expr);
}
