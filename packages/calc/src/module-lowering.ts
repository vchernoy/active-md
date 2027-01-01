/**
 * Turns a module into ordinary definitions (#611). A plain library becomes a record of its data and one function for each
 * exported function. A module with inputs, a calculator, becomes a function of them whose result is that record; its own
 * functions become helpers, which get the inputs that they read as hidden arguments. Private keys cannot be spelled by a
 * Calc expression.
 */
import { allowsModuleName, arrayFunction, builtin, constant } from './builtins.js';
import type { Declarations } from './declarations.js';
import type { ModuleSource } from './module-syntax.js';
import { ParseError } from './parse-error.js';
import { MAX_FIELDS } from './record-limits.js';
import { functionAsValue, functionScope, localAsFunction } from './references.js';
import { rewriteNames, type NameRewrite } from './rewrite-names.js';
import type { Statement, StatementOf } from './statement.js';
import { DEFAULT_LIMITS, type CalculatorHelper, type Diagnostic, type Expr, type LocalDefinition, type RecordField, type Span } from './types.js';

/** `locals`: a calculator's values, in the body of its function, whose parameters are the inputs (`params`). */
type Lowered = { statements: Statement[]; locals: LocalDefinition[]; params: string[]; paramSpans: Span[]; helpers: ReadonlyMap<string, CalculatorHelper> };

/** The definitions of `m`, which is then added to `scope`. */
export function lowerModule(m: ModuleSource, scope: Declarations): Statement[] {
  const { name, nameSpan, span, close, defaults, literals, members } = m;
  const names = createMemberNames(m, scope);
  const lift = defaults.size > 0 && [...members.values()].some(d => d.kind === 'function');
  const { statements, locals, params, paramSpans, helpers } = lift ? liftHelpers(m, names) : placeMembers(m, names, `@${scope.moduleCount}:`);
  const fields: RecordField[] = [];
  for (const [member, at] of m.exports) {
    if (members.get(member)!.kind !== 'function')
      fields.push({ name: member, nameSpan: at, expr: { kind: 'ref', name: names.key(member)!, span: at } });
  }
  const out: Statement[] = [...literals, ...statements];
  if (!defaults.size) {
    if (fields.length) out.push({ kind: 'value', name, nameSpan, span, expr: { kind: 'record', fields, span } });
    scope.declareModule(name);
    return out;
  }
  if (arrayFunction(name) && !allowsModuleName(name)) throw new ParseError('calculator name conflicts with an array built-in', nameSpan);
  if (!fields.length) throw new ParseError('a calculator must export at least one data value', close);
  if (fields.length > MAX_FIELDS) throw new ParseError(`at most ${MAX_FIELDS} module outputs`, close);
  const body: Expr = { kind: 'block', defs: locals, result: { kind: 'record', fields, span }, span };
  out.push({ kind: 'function', name, nameSpan, params, paramSpans, body, span, declaredParams: [...defaults.values()], memberCount: defaults.size - literals.length + locals.length });
  scope.declareModule(name, { target: name, declarations: defaults, defaults, helpers });
  return out;
}

/** What the members defined so far are called in the program, and what a name in a definition below them means. */
type MemberNames = {
  key(member: string): string | undefined;
  define(member: string, key: string): void;
  /** Members, imports and built-ins only: a module can't read the document. */
  readonly rewrite: Required<NameRewrite>;
};

function createMemberNames({ name, imports }: ModuleSource, scope: Declarations): MemberNames {
  const keys = new Map<string, string>();
  return {
    key: member => keys.get(member),
    define(member, key) { keys.set(member, key); },
    rewrite: {
      ref(e) {
        const key = keys.get(e.name);
        if (key) return { ...e, name: key };
        // An imported calculator call can include references to its own defaults.
        if (imports.has(e.name) || e.name.includes('::default::')) return e;
        const value = constant(e.name);
        if (value !== undefined) return { kind: 'num', value, span: e.span };
        throw new ParseError(`unknown name "${e.name}" in module "${name}"`, e.span);
      },
      call(e, bound) {
        const root = e.qualifier ?? e.fn;
        if (bound.has(root)) {
          if (!e.qualifier) throw new ParseError(localAsFunction(e.fn), e.span);
        } else {
          const key = keys.get(e.fn);
          if (key) return key;
          if (builtin(e.fn) || (arrayFunction(e.fn) && !scope.isShadowed(e.fn))) return e.fn;
          if ((e.qualifier || scope.calculators.has(root)) && imports.has(root)) return e.fn;
        }
        throw new ParseError(`unknown function "${e.fn}" in module "${name}"`, e.span);
      },
    },
  };
}

/** Each member as a definition of its own, or as a parameter or local of a calculator. `prefix` makes the keys of private members. */
function placeMembers({ name, members, defaults, exports }: ModuleSource, names: MemberNames, prefix: string): Lowered {
  const out: Lowered = { statements: [], locals: [], params: [], paramSpans: [], helpers: new Map() };
  for (const d of members.values()) {
    const key = defaults.size ? d.name : d.kind === 'function' && exports.has(d.name) ? `${name}.${d.name}` : prefix + d.name;
    if (d.kind === 'input') {
      out.params.push(key);
      out.paramSpans.push(d.nameSpan);
    } else if (d.kind === 'function') {
      out.statements.push({ ...d, name: key, body: rewriteNames(d.body, names.rewrite, new Set(d.params)) });
    } else {
      const value = { ...d, name: key, expr: rewriteNames(d.expr, names.rewrite) };
      (defaults.size ? out.locals : out.statements).push(value);
    }
    names.define(d.name, key);
  }
  return out;
}

/**
 * A calculator with functions of its own. Preserve the value graph as block locals. A helper sees only the earlier
 * locals it reads, with transitive inputs passed as hidden typed arguments.
 */
function liftHelpers(m: ModuleSource, names: MemberNames): Lowered {
  const out: Statement[] = [], locals: LocalDefinition[] = [], params: string[] = [], paramSpans: Span[] = [];
  const lifted = new Map<string, CalculatorHelper>();
  /** The members each value reads. */
  const dependencies = new Map<string, Set<string>>();
  let expanded = 0;
  for (const d of m.members.values()) {
    if (d.kind === 'input') {
      params.push(keyOf(d.name));
      paramSpans.push(d.nameSpan);
      names.define(d.name, keyOf(d.name));
      continue;
    }
    const used = new Set<string>();
    const lexical = captureMembers(names, lifted, used);
    if (d.kind === 'value') {
      locals.push({ name: keyOf(d.name), nameSpan: d.nameSpan, span: d.span, expr: rewriteNames(d.expr, lexical) });
      dependencies.set(d.name, used);
      names.define(d.name, keyOf(d.name));
      continue;
    }
    const problems: Diagnostic[] = [];
    functionScope(d, problems);
    if (problems.length) throw new ParseError(problems[0]!.message, problems[0]!.span!);
    const body = rewriteNames(d.body, lexical, new Set(d.params));
    // Set iteration also visits newly added dependencies. No recursive expansion.
    for (const member of used) for (const dep of dependencies.get(member) ?? []) used.add(dep);
    const defs = locals.filter(v => used.has(v.name.slice(1)));
    for (const v of defs) {
      expanded += v.span.end - v.span.start + 1;
      if (expanded > DEFAULT_LIMITS.maxSourceLength) throw new ParseError('module helper dependencies are too large', d.nameSpan);
    }
    const inputs = [...used].filter(n => m.defaults.has(n));
    lifted.set(d.name, { fn: `${m.name}::${d.name}`, inputs, arity: d.params.length });
    out.push(helperFunction(m, d, body, inputs, defs));
  }
  return { statements: out, locals, params, paramSpans, helpers: new Map([...lifted].filter(([member]) => m.exports.has(member))) };
}

/** The key of an input or a value of a calculator with helpers. */
const keyOf = (member: string): string => `$${member}`;

/** Like `names`, but a call to a helper passes the inputs that the helper reads. The members that are read are added to `used`. */
function captureMembers(names: MemberNames, lifted: ReadonlyMap<string, CalculatorHelper>, used: Set<string>): NameRewrite {
  const capture = (member: string, span: Span): Expr => {
    used.add(member);
    return { kind: 'ref', name: keyOf(member), span };
  };
  return {
    ref(e) {
      if (names.key(e.name)) return capture(e.name, e.span);
      if (lifted.has(e.name)) throw new ParseError(functionAsValue(e.name), e.span);
      return names.rewrite.ref(e);
    },
    call(e, bound) {
      const helper = lifted.get(e.fn);
      if (!helper) {
        if (!bound.has(e.fn) && names.key(e.fn)) throw new ParseError(`"${e.fn}" is not a function`, e.span);
        return names.rewrite.call(e, bound);
      }
      if (bound.has(e.fn)) throw new ParseError(localAsFunction(e.fn), e.span);
      if (e.args.length !== helper.arity) throw new ParseError(`wrong argument count for "${e.fn}"`, e.span);
      const args = [...helper.inputs.map(n => capture(n, e.span)), ...e.args];
      return { ...e, fn: helper.fn, args, authored: { name: e.fn, hidden: helper.inputs.length } };
    },
  };
}

/** The function for the helper `d`. `inputs`: the module's inputs it reads, as its first parameters. `defs`: the values it reads, as its first locals. */
function helperFunction(m: ModuleSource, d: StatementOf<'function'>, body: Expr, inputs: readonly string[], defs: LocalDefinition[]): StatementOf<'function'> {
  // Captured definitions were authored outside parameter scope. Keep a
  // same-named helper parameter from shadowing their imports or built-ins.
  const renamed = new Map<string, string>();
  if (defs.length) for (const arg of d.params) {
    if (m.imports.has(arg) || arrayFunction(arg)) renamed.set(arg, `@${arg}`);
  }
  const expr = renamed.size ? rewriteNames(body, { ref: e => ({ ...e, name: renamed.get(e.name) ?? e.name }) }) : body;
  return { kind: 'function', name: `${m.name}::${d.name}`, nameSpan: d.nameSpan, span: d.span,
    params: [...inputs.map(keyOf), ...d.params.map(p => renamed.get(p) ?? p)], declaredParams: inputs.map(input => m.defaults.get(input)!),
    paramSpans: [...inputs.map(input => m.members.get(input)!.nameSpan), ...d.paramSpans],
    body: defs.length ? { kind: 'block', defs, result: expr, span: expr.span } : expr };
}
