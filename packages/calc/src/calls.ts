/** Calls to the document's functions (#275): checking them, linking them with their definitions, and what they add to an expression. */
import { ARRAY_FUNCTIONS, arrayFunction, builtin, takes, wrongCount } from './builtins.js';
import { MAX_NESTING, nesting } from './expr-nesting.js';
import { calleeName, fullName, shownName } from './internal-names.js';
import { lineNote } from './line-names.js';
import type { Call, DefinedNames } from './references.js';
import { suggestion } from './suggest.js';
import type { Diagnostic, Expr } from './types.js';

/**
 * Check calls to user functions (#275): the callee must be a function defined above (so there is
 * no recursion), and the number of arguments must match. `self` is the function being defined.
 */
export function checkCalls(calls: readonly Call[], { names, functions, firstAt, lines }: DefinedNames, problems: Diagnostic[], self?: string): void {
  for (const c of calls) {
    const info = names.get(c.name), name = shownName(c.name);
    const array = arrayFunction(c.name);
    // An array function (#376), unless a function of that name is defined above.
    if (array && !(info?.kind === 'function')) {
      if (!takes(array, c.args)) problems.push({ severity: 'error', span: c.span, message: wrongCount(c.name, array, c.args) });
      continue;
    }
    if (!info) {
      const later = firstAt?.get(c.name);
      problems.push({ severity: 'error', span: c.span, message: c.name === self ? `"${name}" can't call itself; a function can call only functions defined above it`
        : later ? `"${name}" is defined later${lineNote(later, c.span, lines)}; a function must be defined above its calls` : `unknown function "${name}"${suggestion(c.name, names, true)}` });
      continue;
    }
    if (info.kind !== 'function') { problems.push({ severity: 'error', span: c.span, message: `"${name}" is not a function` }); continue; }
    const fn = functions?.get(c.name);
    if (fn && fn.params.length !== c.args)
      problems.push({ severity: 'error', span: c.span, message: `${name} takes ${fn.params.length} argument${fn.params.length === 1 ? '' : 's'}, got ${c.args}` });
  }
}

/**
 * Document names an expression depends on: its own references, plus every name the functions it
 * calls read (#275). A call to a function with an error depends on that function's name.
 */
export function freeNames(refs: Iterable<string>, calls: readonly Call[], { functions }: Pick<DefinedNames, 'functions'>): Set<string> {
  const out = new Set(refs);
  for (const c of calls) {
    const fn = functions?.get(c.name);
    if (fn) for (const name of fn.free) out.add(name);
    else out.add(c.name);
  }
  return out;
}

/**
 * An expression that calls user functions must stay within a fixed structural depth (#275), so
 * that preparation, cost and evaluation never exhaust the JS stack. The host's own, possibly
 * tighter, nesting limit is enforced at evaluation: see `sourceDepth`. `e` has its calls linked.
 */
export function checkNesting(e: Expr, calls: readonly Call[], problems: Diagnostic[]): void {
  if (!calls.length) return;
  const depth = nesting(e, new Map());
  if (depth > MAX_NESTING) problems.push({ severity: 'error', span: e.span, message: `the calculation nests too deeply with the functions it calls (${depth} levels, limit ${MAX_NESTING})` });
}

/** Whether `name`, a name of an array built-in, is a document function with an error. */
const failedFunction = (name: string, { names, functions }: DefinedNames): boolean =>
  arrayFunction(name) !== undefined && names.get(name)?.kind === 'function' && !functions?.has(name);

/**
 * Link each call to a user function with its definition (#275). Built-in calls are unchanged. A call to a function
 * with an error never runs the array built-in of the same name (#675): it becomes a read of that name, whose
 * result is `depends on an error in text`, as evaluation gives for a call to any other function with an error.
 *
 * What `e` reads of a library's private names gets the name that messages show (#869): evaluation knows no modules.
 * `name`: the value that `e` defines. `rates.worst` only reads the private one, and isn't told that it depends on itself.
 */
export function bindCalls(e: Expr, defined: DefinedNames, name?: string): Expr {
  if (!defined.functions?.size && !defined.modules?.length && !Object.keys(ARRAY_FUNCTIONS).some(name => failedFunction(name, defined))) return e;
  return link(e, defined, name);
}

function link(e: Expr, defined: DefinedNames, name: string | undefined): Expr {
  const bind = (x: Expr): Expr => link(x, defined, name);
  /** `x`, which reads `key`, with the name to show if that isn't `written`, what messages show without it. */
  const shown = <E extends Extract<Expr, { shown?: string }>>(x: E, key: string, written = shownName(key)): E => {
    const full = fullName(key, defined.modules);
    return full === written ? x : { ...x, shown: full };
  };
  switch (e.kind) {
    case 'str': case 'num': case 'none':
    case 'skip': return e;
    case 'ref': return fullName(e.name, defined.modules) === name ? e : shown(e, e.name);
    case 'arrayRef': return shown(e, e.name); // an array is bound at its definition (#376)
    case 'coalesce': return { ...e, left: bind(e.left), right: bind(e.right) };
    case 'neg':
    case 'not': return { ...e, arg: bind(e.arg) };
    case 'if': return { ...e, args: e.args.map(bind) };
    case 'bin': return { ...e, left: bind(e.left), right: bind(e.right) };
    case 'block': return { ...e, defs: e.defs.map(d => ({ ...d, expr: bind(d.expr) })), result: bind(e.result) };
    case 'record': return { ...e, fields: e.fields.map(f => ({ ...f, expr: bind(f.expr) })) };
    case 'with': return { ...e, base: bind(e.base), rec: bind(e.rec) };
    case 'field': return { ...e, of: bind(e.of) };
    case 'index': return { ...e, of: bind(e.of), index: bind(e.index) };
    case 'array': return { ...e, items: e.items.map(bind) };
    case 'for': return { ...e, source: bind(e.source), ...(e.filter ? { filter: bind(e.filter) } : {}), body: bind(e.body) };
    case 'loop': return { ...e, init: bind(e.init), over: bind(e.over), body: bind(e.body) };
    case 'call': {
      if (failedFunction(e.fn, defined)) return { kind: 'ref', name: e.fn, span: e.span };
      const target = builtin(e.fn) ? undefined : defined.functions?.get(e.fn);
      const call = { ...e, args: e.args.map(bind), ...(target ? { target } : {}) };
      // Without a definition it is an error, which travels like that of a value. `cheap.fee` is a full name already.
      return target || calleeName(e).includes('.') ? call : shown(call, e.fn, calleeName(e));
    }
  }
}
