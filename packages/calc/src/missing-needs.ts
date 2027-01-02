import { isBuiltin } from './builtins.js';
import { authored, fullName } from './internal-names.js';
import { clip, firstPath, nameOf } from './missing-messages.js';
import { isLocal, type Names, type Place } from './missing-scope.js';
import type { Steps } from './missing-steps.js';
import { ARITHMETIC, PRESENT, UNSURE, type Missing } from './missing-values.js';
import type { Expr } from './types.js';

/** Places that need a value that is there, and why a given one isn't good enough. */
export class Needs {
  /** `modules`: see `Program.modules`. */
  constructor(private readonly names: Names, private readonly steps: Steps, private readonly modules?: readonly string[]) {}

  /** Reports `e`, which can be `v`, where a value that is there is needed. `need`: what needs it, as in "a condition needs a number". */
  check(e: Expr, v: Missing, at: Place, need: string): void {
    if (v !== PRESENT) at.problems.report(e.span, this.explain(e, v, at, need));
  }

  /** Why `v`, which `e` gives when it is known, is refused. Looking for the cause takes steps. */
  explain(e: Expr | undefined, v: Missing, at: Place, need: string): string {
    if (e?.kind === 'none') return `none is a missing number, and ${need}`;
    const base = e && nameOf(e), path = clip(firstPath(v)), name = base && clip(base + path);
    const what = name ? `"${name}"` : e?.kind === 'field' && !path ? `the field "${clip(e.name)}"` : path.startsWith('.') ? `the field "${path.slice(1)}"` : path ? 'an element' : 'this number';
    if (v === UNSURE) return `calc can't tell whether ${what} can be missing, and ${need}`;
    const read = e?.kind === 'ref' && !isLocal(e.name, at) ? e.name : undefined;
    const from = read !== undefined ? this.names.causeOf(read) : e && !base ? this.sourceOf(e, at) : undefined;
    const cause = from === undefined ? undefined : clip(fullName(from, this.modules, read ?? from));
    return `${what} can be missing${cause && cause !== name ? ` because "${cause}" can be missing` : ''}, and ${need}; `
      + (name && !name.includes('[') ? `use ${name} ?? 0, or test isNone(${name}) first` : 'give it a value with ??, or name it and test isNone(name) first');
  }

  /** The first name that can make `e` missing; it looks through arithmetic, built-ins and branches only. */
  sourceOf(e: Expr, at: Place): string | undefined {
    this.steps.take();
    const first = (list: readonly Expr[]): string | undefined => {
      for (const x of list) { const found = this.sourceOf(x, at); if (found !== undefined) return found; }
      return undefined;
    };
    switch (e.kind) {
      case 'ref': return this.names.read(e.name, at).k === 'missing' && authored(e.name) ? e.name : undefined;
      case 'neg': return this.sourceOf(e.arg, at);
      case 'bin': return ARITHMETIC.has(e.op) ? first([e.left, e.right]) : undefined;
      case 'coalesce': return this.sourceOf(e.right, at);
      case 'call': return e.target || e.fn === 'isNone' || !isBuiltin(e.fn) ? undefined : first(e.args);
      case 'array': return first(e.items);
      case 'if': return first(e.args.filter((_, i) => i % 2 === 1 || i === e.args.length - 1));
      default: return undefined;
    }
  }
}
