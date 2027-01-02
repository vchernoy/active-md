/** The names an expression reads and the functions it calls, and the scope rules of blocks, loops and parameters (#217, #275, #376). */
import { arrayFunction, builtin, takes, wrongCount } from './builtins.js';
import { ownName, PLACEHOLDER, shownName, UNREAD } from './internal-names.js';
import { type BlockLines, lineNote, linePlace } from './line-names.js';
import type { StatementOf } from './statement.js';
import { suggestion } from './suggest.js';
import type { Diagnostic, Expr, NameInfo, Span, UserFunction } from './types.js';

/** What an expression can read: a whole program, or the definitions above a statement. */
export type DefinedNames = {
  readonly names: ReadonlyMap<string, NameInfo>;
  /** The functions without an error. */
  readonly functions?: ReadonlyMap<string, UserFunction> | undefined;
  /** Where each name of the document is first defined, so that a name used too early gets a message of its own. */
  readonly firstAt?: ReadonlyMap<string, Span>;
  /** Where each block starts in the document, for the lines that messages name (#772). */
  readonly lines?: BlockLines;
  /** See `Program.modules`. */
  readonly modules?: readonly string[];
};

/** One block's names while its references are checked: all its locals, and those defined so far. */
export type Scope = { names: Map<string, Span>; visible: Set<string>; used: Set<string>; current?: string; parent?: Scope };

/** A call to a name that isn't a built-in: checked against document functions by the caller (#275). */
export type Call = { name: string; span: Span; args: number };

export type RefContext = {
  /** Calls to user functions go here; without it they are unknown functions. */
  calls?: Call[];
  /** Unused-local warnings go here; without it they are dropped. */
  warnings?: Diagnostic[];
  /** Every block-local name seen, for the "local to a block" hint on unknown names. */
  locals?: Map<string, Span>;
  /** Where each block starts in the document, for the lines that messages name (#772). */
  lines?: BlockLines;
  scope?: Scope;
  /** Source-local evidence shared by copies of a flattened record block (#325). */
  onLocalUse?: (span: Span) => void;
  onUnusedLocal?: (warning: Diagnostic) => void;
};

/**
 * Free names an expression refers to (block locals are resolved and left out); also checks calls
 * against the built-ins and block scope rules (#217).
 */
export function collectRefs(expr: Expr, refs: Map<string, Span>, problems: Diagnostic[], context: RefContext = {}): void {
  const visit = (e: Expr): void => collectRefs(e, refs, problems, context);
  switch (expr.kind) {
    case 'str': case 'num': case 'none':
    case 'skip': return;
    case 'coalesce': visit(expr.left); visit(expr.right); return;
    case 'ref': {
      for (let s = context.scope; s; s = s.parent) {
        if (s.visible.has(expr.name)) { s.used.add(expr.name); context.onLocalUse?.(s.names.get(expr.name)!); return; }
        const at = s.names.get(expr.name);
        // A block that defines a name never reads an outer one with that name (rules 5 and 6).
        if (at) {
          problems.push({ severity: 'error', span: expr.span, message: s.current === expr.name ? `"${shownName(expr.name)}" can't refer to itself`
            : `"${shownName(expr.name)}" is used before its definition in this block${lineNote(at, expr.span, context.lines)}` });
          return;
        }
      }
      if (!refs.has(expr.name)) refs.set(expr.name, expr.span);
      return;
    }
    case 'not':
    case 'neg': visit(expr.arg); return;
    case 'if': for (const arg of expr.args) visit(arg); return;
    case 'bin': visit(expr.left); visit(expr.right); return;
    case 'call': collectCall(expr, problems, context); for (const a of expr.args) visit(a); return;
    case 'record': for (const f of expr.fields) visit(f.expr); return;
    case 'with': visit(expr.base); visit(expr.rec); return;
    case 'field': visit(expr.of); return;
    case 'index': visit(expr.of); visit(expr.index); return;
    case 'array': for (const item of expr.items) visit(item); return;
    // A document array is read by name; its own names were checked at its definition (#376).
    case 'arrayRef': if (!refs.has(expr.name)) refs.set(expr.name, expr.span); return;
    case 'for': {
      // The 0.23.0 filter `if c do e` still works; the body form `if c then e` is the one to use (#396).
      if (expr.doFilter) context.warnings?.push({ severity: 'warning', span: expr.doFilter, message: `write "then" here: for ${shownName(expr.name)} in … if condition then value; "if … do" is the older form` });
      // The source is read outside the loop; the name is visible in the filter and the body (#376).
      visit(expr.source);
      const scope: Scope = { names: new Map([[expr.name, expr.nameSpan]]), visible: new Set([expr.name]), used: new Set(), ...(context.scope ? { parent: context.scope } : {}) };
      if (context.locals && !context.locals.has(expr.name) && !expr.name.startsWith(UNREAD)) { context.locals.set(expr.name, expr.nameSpan); loopNames.set(expr.nameSpan, 'for'); }
      const inner: RefContext = { ...context, scope };
      if (expr.filter) collectRefs(expr.filter, refs, problems, inner);
      collectRefs(expr.body, refs, problems, inner);
      return;
    }
    case 'loop': {
      // The initial value and the source are read outside the loop; the state and the element only in the body (#451).
      visit(expr.init);
      visit(expr.over);
      const scope: Scope = { names: new Map([[expr.state, expr.stateSpan], [expr.name, expr.nameSpan]]), visible: new Set([expr.state, expr.name]), used: new Set(), ...(context.scope ? { parent: context.scope } : {}) };
      for (const [n, span] of [[expr.state, expr.stateSpan], [expr.name, expr.nameSpan]] as const)
        if (context.locals && !context.locals.has(n) && !n.startsWith(UNREAD)) { context.locals.set(n, span); loopNames.set(span, expr.mode); }
      collectRefs(expr.body, refs, problems, { ...context, scope });
      return;
    }
    case 'block': collectBlock(expr, refs, problems, context);
  }
}

/** Check a call to a built-in. One to anything else is collected for the caller, or is an unknown function. */
function collectCall(expr: Extract<Expr, { kind: 'call' }>, problems: Diagnostic[], context: RefContext): void {
  const b = builtin(expr.fn);
  const array = arrayFunction(expr.fn);
  if (!b) {
    let scope = expr.qualifier ? undefined : context.scope;
    while (scope && !scope.names.has(expr.fn)) scope = scope.parent;
    if (scope) {
      problems.push({ severity: 'error', message: localAsFunction(expr.fn), span: expr.span });
      // The call was meant to use it, so it gets no warning that nothing does.
      scope.used.add(expr.fn);
      context.onLocalUse?.(scope.names.get(expr.fn)!);
    }
    // An array function (#376) is checked with the user's functions: a function of the same name, defined above, wins.
    else if (context.calls) context.calls.push({ name: expr.fn, span: expr.span, args: expr.args.length });
    else if (array) {
      if (!takes(array, expr.args.length)) problems.push({ severity: 'error', message: wrongCount(expr.fn, array, expr.args.length), span: expr.span });
    }
    else problems.push({ severity: 'error', message: `unknown function "${shownName(expr.fn)}"`, span: expr.span });
  } else if (expr.args.length < b.min || expr.args.length > b.max) {
    const want = b.min === b.max ? `${b.min}` : b.max === Infinity ? `at least ${b.min}` : `${b.min} or ${b.max}`;
    problems.push({ severity: 'error', message: `${expr.fn} takes ${want} argument${(b.max === Infinity ? b.min : b.max) === 1 ? '' : 's'}, got ${expr.args.length}`, span: expr.span });
  }
}

/** A block: its locals in order, then the result, and a warning for each local that nothing reads. */
function collectBlock(expr: Extract<Expr, { kind: 'block' }>, refs: Map<string, Span>, problems: Diagnostic[], context: RefContext): void {
  const scope: Scope = { names: new Map(), visible: new Set(), used: new Set(), ...(context.scope ? { parent: context.scope } : {}) };
  // The statements with a redefinition error (#844): their other names are not warned about, as the error comes first.
  const redefined = new Set<string>();
  for (const d of expr.defs) {
    const prior = scope.names.get(d.name);
    if (prior) redefined.add(`${d.span.start}:${d.span.end}`);
    if (prior) problems.push({ severity: 'error', span: d.nameSpan, message: `"${shownName(d.name)}" is already defined in this block${lineNote(prior, d.nameSpan, context.lines)}` });
    else scope.names.set(d.name, d.nameSpan);
    if (context.locals && !context.locals.has(d.name) && !d.name.startsWith(UNREAD) && !d.scopeOnly) {
      context.locals.set(d.name, d.nameSpan);
      if (d.binder) loopNames.set(d.nameSpan, d.binder);
    }
  }
  const inner: RefContext = { ...context, scope };
  for (const d of expr.defs) {
    scope.current = d.name;
    collectRefs(d.expr, refs, problems, inner);
    scope.visible.add(d.name);
  }
  delete scope.current;
  collectRefs(expr.result, refs, problems, inner);
  // A record local (#298) is one local per field, named "local.field": warn once, if no field is read.
  const warned = new Set<string>();
  for (const d of expr.defs) {
    // A literal's unread fields (#298) are kept only to be checked.
    if (d.name.startsWith(UNREAD) || d.scopeOnly || redefined.has(`${d.span.start}:${d.span.end}`)) continue;
    const dot = d.name.indexOf('.');
    const local = dot < 0 ? d.name : d.name.slice(0, dot);
    if (warned.has(local)) continue;
    const used = dot < 0 ? scope.used.has(d.name) : expr.defs.some(x => x.name.startsWith(`${local}.`) && scope.used.has(x.name));
    if (used) continue;
    warned.add(local);
    const warning: Diagnostic = { severity: 'warning', span: d.nameSpan, message: d.binder ? `the name "${shownName(local)}" in the pattern is not used by the loop` : `the local "${shownName(local)}" is not used by the block's result` };
    if (context.onUnusedLocal) context.onUnusedLocal(warning); else context.warnings?.push(warning);
  }
}

/**
 * The parameters' scope for checking a function body (#275). Duplicate parameters, and body
 * locals that reuse a parameter's name, are errors.
 */
export function functionScope(r: StatementOf<'function'>, problems: Diagnostic[]): Scope {
  const names = new Map<string, Span>();
  r.params.forEach((param, i) => {
    const prior = names.get(param);
    if (prior) problems.push({ severity: 'error', span: r.paramSpans[i]!, message: `"${shownName(param)}" is already a parameter of ${ownName(r.name)}` });
    else names.set(param, r.paramSpans[i]!);
  });
  if (r.body.kind === 'block') for (const d of r.body.defs) {
    if (names.has(d.name)) problems.push({ severity: 'error', span: d.nameSpan, message: `"${shownName(d.name)}" is already a parameter of ${ownName(r.name)}` });
  }
  return { names, visible: new Set(names.keys()), used: new Set() };
}

/** The name spans of `for` loops and of `fold`/`scan` (#451), so the unknown-name hint can say which construct a name belongs to (#376). */
const loopNames = new WeakMap<Span, string>();

/** The unknown-name message, with a hint when the name exists only inside a block or a `for`, or a known name is close (#613). */
export function unknownName(ref: string, at: Span, locals: ReadonlyMap<string, Span>, { names, lines }: DefinedNames): string {
  if (ref === PLACEHOLDER) return '"_" is a placeholder and has no value';
  const local = locals.get(ref), name = shownName(ref);
  if (!local || (local.block !== at.block && lines?.modules?.has(local.block))) return `unknown name "${name}"${suggestion(ref, names)}`;
  return `unknown name "${name}"; "${name}" is local to the ${loopNames.get(local) ?? 'block'}${lines ? ` ${linePlace(local, at, lines)}` : ''}`;
}

/** A call to a name that is a parameter, a local or the name of a loop there. What it holds is not always known here: it can be an array too, or in a module a record. */
export const localAsFunction = (name: string): string => `"${shownName(name)}" is a local name here, not a function`;

/** A function name used without a call (#275). */
export function functionAsValue(ref: string): string {
  const name = shownName(ref);
  return `"${name}" is a function; call it as ${name}(…)`;
}
