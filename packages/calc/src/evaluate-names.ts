/** Names: what a read of one gives, and the locals of a block. */
import { constant } from './builtins.js';
import { dependsOnError, failure, readName } from './evaluation-error.js';
import type { Evaluation } from './evaluation.js';
import { named, type Frame } from './frames.js';
import { fromInput } from './host-values.js';
import type { ExprOf, HostArray } from './types.js';
import { NONE, type Value } from './values.js';

export function evalRef(expr: ExprOf<'ref'>, cx: Evaluation, frame: Frame | undefined): Value {
  for (let f = frame; f; f = f.parent) {
    const def = f.defs.get(expr.name);
    if (!def) continue;
    let v = f.values.get(expr.name);
    // A local's expression sees its own block's earlier locals; parse() rejects later and self references.
    // A parameter's argument is the caller's expression, so it is evaluated where the call was written.
    if (v === undefined) f.values.set(expr.name, v = cx.evaluate(def, f.call ? f.call.caller : f));
    return v;
  }
  return documentValue(expr, cx);
}

/** The value of a name that no local hides: a document name or a built-in constant. */
function documentValue(expr: ExprOf<'ref'>, { lookup, budget }: Evaluation): Value {
  const value = constant(expr.name);
  const r = lookup(expr.name) ?? (value === undefined ? undefined : { kind: 'value' as const, value });
  if (!r) throw failure(`unknown name "${readName(expr)}"`, expr.span);
  if (r.kind === 'error') throw dependsOnError(readName(expr), expr.span);
  // The parser reads a record name through its fields; only a hand-built tree gets here.
  if (r.kind === 'record') throw failure(`"${readName(expr)}" is a record { ${r.fields.join(', ')} }; use one of its fields`, expr.span);
  if (r.kind === 'none') return NONE;
  // An array name never comes back computed here: only an array input's own value does (#86), and it holds no null.
  if (r.kind === 'array') return fromInput(r.items as HostArray, expr, budget);
  return r.value;
}

/** The frame of a block's locals, for its result. Of two locals with one name it keeps the first. */
export function blockFrame(expr: ExprOf<'block'>, parent: Frame | undefined): Frame {
  const defs = named(expr, function* () {
    const seen = new Set<string>();
    for (const d of expr.defs) if (!seen.has(d.name)) { seen.add(d.name); yield [d.name, d.expr]; }
  });
  return { defs, values: new Map(), ...(parent ? { parent } : {}) };
}
