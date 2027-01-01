import { shownName } from './internal-names.js';
import { lineNote, type BlockLines } from './line-names.js';
import { fieldsOf } from './record-form.js';
import { tooManyFields } from './record-limits.js';
import type { Report } from './resolve-report.js';
import type { EarlyRead, Scope } from './resolve-scope.js';
import { arrayType, toArray, typeOf, type Resolve, type Resolved } from './resolved.js';
import { isShape } from './shapes.js';
import type { Expr, LocalDefinition, Span } from './types.js';

/**
 * A block: a record-valued local becomes one local per leaf field, named with dots, as a record of the document does.
 * `lines`: where messages name another line of the document.
 */
export function resolveBlock(e: Extract<Expr, { kind: 'block' }>, resolve: Resolve, scope: Scope, report: Report, lines: BlockLines | undefined): Resolved {
  const declared = new Map<string, Span>();
  for (const d of e.defs) if (!declared.has(d.name)) declared.set(d.name, d.nameSpan);
  const block = scope.enterBlock(declared);
  const defs: LocalDefinition[] = [];
  const recordLocals = new Map<string, Span>();
  // Other checks report a repeated name, but flattening hides it when one of the two is a record.
  const repeated = (d: LocalDefinition, earlier: Span): void =>
    report.error(d.nameSpan, `"${shownName(d.name)}" is already defined in this block${lineNote(earlier, d.nameSpan, lines)}`);
  for (const d of e.defs) {
    block.defining(d.name);
    const r = resolve(d.expr);
    block.defining(undefined);
    if (r.t === 'record') {
      if (recordLocals.has(d.name) || block.type(d.name) !== undefined) repeated(d, declared.get(d.name)!);
      recordLocals.set(d.name, d.nameSpan);
      if (tooManyFields(d.name, r, report.problems)) continue;
      for (const [name, expr] of fieldsOf(d.name, r)) defs.push({ name, nameSpan: d.nameSpan, expr, span: d.span, ...(d.binder ? { binder: d.binder } : {}) });
      block.define(d.name, r.shape);
    } else {
      if (recordLocals.has(d.name)) repeated(d, recordLocals.get(d.name)!);
      defs.push({ ...d, expr: r.expr });
      if (block.type(d.name) === undefined) block.define(d.name, typeOf(r));
    }
  }
  const result = resolve(e.result);
  scope.leave();
  for (const read of block.earlyReads) {
    if (isShape(block.type(read.name) ?? 'number')) report.error(read.span, earlyReadProblem(read, declared.get(read.name)!, lines));
  }
  if (result.t === 'record') return { ...result, form: { k: 'block', defs, result: result.form }, span: e.span };
  const expr: Expr = { ...e, defs, result: result.expr };
  // An array keeps its element shape through the block (#507).
  return result.t === 'array' ? toArray(expr, arrayType(result)) : { t: result.t, expr };
}

/** What is wrong with a read of a record before its definition. Other locals are checked elsewhere; a record's name is gone by then. */
function earlyReadProblem({ name: key, span, self, call }: EarlyRead, definition: Span, lines: BlockLines | undefined): string {
  const name = shownName(key);
  if (call) return `"${name}" is a record here, not a function`;
  return self ? `"${name}" can't refer to itself` : `"${name}" is used before its definition in this block${lineNote(definition, span, lines)}`;
}
