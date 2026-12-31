import { isStackOverflow } from './evaluate.js';
import { UNREAD } from './records.js';
import type { Diagnostic, Expr, Program, Span, UserFunction } from './types.js';

/**
 * Where a number can be missing (#547, DESIGN "Missing numbers").
 *
 * Types say nothing about it: `none` is typed as a number. This is a separate pass over the checked
 * expressions as they were written, before simplification, so its answer never depends on what the
 * simplifier could fold: `if 1 then 5 else none` can be missing. It computes an abstract value for
 * each expression, the places in the value that can hold a missing number, and reports every
 * decision (a condition, a comparison, an index …) that reads one of them.
 *
 * A function's body is analysed once with every argument present, which reports the problems that
 * are its own, and again for each other combination of argument values a call gives it. Those
 * results are remembered, and a problem only such a call causes is reported at the call. The work
 * is counted in steps; past the limit the analysis gives up, says so once, and treats everything
 * it has not reached as unsure, which no decision and no host accepts.
 */

/**
 * What of a value can be missing. `PRESENT`: nothing. `MISSING`: the value itself, a number.
 * `arr`: something in its elements; `rec`: something in the listed fields, the others are present.
 * `UNSURE`: the analysis gave up. Values are interned, so equal ones are the same object.
 */
export type Missing =
  | { readonly k: 'present' | 'missing' | 'unsure'; readonly id: number }
  | { readonly k: 'arr'; readonly id: number; readonly of: Missing }
  | { readonly k: 'rec'; readonly id: number; readonly fields: ReadonlyMap<string, Missing> };
export const PRESENT: Missing = { k: 'present', id: 0 };
const MISSING: Missing = { k: 'missing', id: 1 };
const UNSURE: Missing = { k: 'unsure', id: 2 };

/** Steps for a whole document's definitions, and for one expression a host compiles. */
const DOCUMENT_STEPS = 500_000;
const EXPRESSION_STEPS = 100_000;
class Exhausted extends Error {}

/** Names in scope, innermost first; a name not found is a document name. */
type Env = { readonly names: Map<string, Missing>; readonly parent?: Env } | undefined;
/** `through`: the functions between the call and the code with the problem, outermost first. */
type Problem = { span: Span; text: string; through: readonly string[] };
type Called = { value: Missing; problem?: Problem };

/**
 * Results to reuse. What a document's own analysis finds is kept; what one host expression finds goes
 * into a layer of its own, dropped with it. So the memory is bounded by the steps of the document and
 * of one expression, and an expression's answer never depends on what was compiled before it.
 */
class Cache<K, V> {
  private readonly kept = new Map<K, V>();
  private layer: Map<K, V> | undefined;
  get(key: K): V | undefined { return this.layer?.get(key) ?? this.kept.get(key); }
  set(key: K, value: V): void { (this.layer ?? this.kept).set(key, value); }
  /** Starts a layer; returns what ends it. */
  begin(): () => void {
    const outer = this.layer;
    this.layer = new Map();
    return () => { this.layer = outer; };
  }
  clear(): void { this.kept.clear(); }
}

/** Whether source text can hold a `none`; a document and an expression without one have nothing to analyse. */
export const mentionsNone = (text: string): boolean => /\bnone\b/.test(text);

/** A name as its author wrote it: private module names (#611) lose their prefix. Undefined for a name the author never wrote. */
export function authored(name: string): string | undefined {
  if (name.startsWith(UNREAD) || name === '@overrides') return undefined;
  return name.replace(/^.*::/, '').replace(/^@(\d+:)?/, '').replace(/^\$/, '');
}
/** A name, or fields and elements read from one, as text. */
function nameOf(e: Expr): string | undefined {
  if (e.kind === 'ref' || e.kind === 'arrayRef') return authored(e.name);
  if (e.kind === 'record') {
    // A record read by its name is a record of its fields' names, all written where the name was.
    const { name, expr } = e.fields[0]!;
    const field = expr.span === e.span ? nameOf(expr) : undefined;
    return field?.endsWith(`.${name}`) ? field.slice(0, -name.length - 1) : undefined;
  }
  if (e.kind !== 'field' && e.kind !== 'index') return undefined;
  const of = nameOf(e.of);
  return of && (e.kind === 'field' ? `${of}.${e.name}` : `${of}[…]`);
}
const callName = (e: Extract<Expr, { kind: 'call' }>): string => e.authored?.name
  ?? (e.qualifier && !e.fn.startsWith(`${e.qualifier}.`) ? e.qualifier : authored(e.fn) ?? e.fn);
/** The first place in a value that can be missing: `''` for itself, `.a`, `[…].b`. */
function firstPath(v: Missing): string {
  if (v.k === 'arr') return `[…]${firstPath(v.of)}`;
  if (v.k !== 'rec') return '';
  const [name, field] = v.fields.entries().next().value!;
  return `.${name}${firstPath(field)}`;
}
/** A message quotes this much of a name: problems are remembered per call, so their text must stay small. */
const clip = (name: string): string => (name.length > 80 ? `${name.slice(0, 79)}…` : name);
const NOWHERE: Span = { block: '', start: 0, end: 0, line: 1, column: 1 };
const keyOf = (s: Span): string => `${s.block}:${s.start}:${s.end}`;
const ARITHMETIC = new Set(['+', '-', '*', '/', '%', '^']);

export class MissingAnalysis {
  /** Document names that can be, or hold, a missing number. Any other name is present, or has an error of its own. */
  readonly names = new Map<string, Missing>();
  /** For a document name, the name its missing number comes from. */
  private readonly causes = new Map<string, string>();
  private readonly interned = new Cache<string, Missing>();
  private readonly joins = new Cache<string, Missing>();
  /** Per function: where its body has problems whatever the arguments are. */
  private readonly owns = new Cache<UserFunction, ReadonlySet<string>>();
  /** Per function and combination of arguments. */
  private readonly calls = new Cache<string, Called>();
  /** Short keys for functions and field names. Values keep unique ids, so one from an ended layer never matches another. */
  private readonly numbers = new Cache<UserFunction | string, number>();
  private nextNumber = 0;
  private nextId = 3;
  private readonly caches = [this.interned, this.joins, this.owns, this.calls, this.numbers] as const;
  private left = DOCUMENT_STEPS;
  private gaveUp = false;
  private sink = new Map<string, Problem>();

  /** A value of the document. `need`: it must be present, and why (a binding of a module's input). */
  define(name: string, expr: Expr, need?: string): Diagnostic[] {
    const found = this.document(expr.span, () => {
      const v = this.value(expr, undefined);
      if (need) { this.need(expr, v, undefined, need); return; }
      if (v === PRESENT) return;
      this.names.set(name, v);
      const from = this.source(expr, undefined);
      const root = from !== undefined ? this.causes.get(from) ?? from : undefined;
      if (root !== undefined && root !== name) this.causes.set(name, root);
    });
    if (this.gaveUp && !need) this.names.set(name, UNSURE);
    return found;
  }
  /** A function of the document: the problems its body has whatever the arguments are. */
  defineFunction(fn: UserFunction): Diagnostic[] {
    return this.document(fn.span, () => { this.own(fn); });
  }
  /** An expression of the document that must be present, such as an input's default. */
  require(expr: Expr, need: string): Diagnostic[] {
    return this.document(expr.span, () => { this.need(expr, this.value(expr, undefined), undefined, need); });
  }
  private document(at: Span, run: () => void): Diagnostic[] {
    if (this.gaveUp) return [];
    const r = this.attempt(run);
    if (r.done) return r.problems;
    this.gaveUp = true;
    for (const cache of this.caches) cache.clear();
    return [{ severity: 'error', span: at, message: `calc can't tell where a number can be missing: the check needs more than ${DOCUMENT_STEPS} steps; use fewer nested loops, and fewer function arguments that can be missing` }];
  }

  /** An expression a host compiles, with a step limit of its own. `need`: why it must be present; left out, it can be missing. */
  expression(expr: Expr, options: { need?: string; scope?: { name: string; value: Missing } } = {}): { value: Missing; diagnostics: Diagnostic[] } {
    const env: Env = options.scope && { names: new Map([[options.scope.name, options.scope.value]]) };
    let value = UNSURE;
    const diagnostics = this.bounded(expr.span, () => {
      value = this.value(expr, env);
      if (options.need) this.need(expr, value, env, options.need);
    });
    return { value, diagnostics };
  }
  /** What a value that starts as `first` can be after any number of steps of `next`, which reads it as `name`. */
  steady(first: Missing, next: Expr, name: string): { value: Missing; diagnostics: Diagnostic[] } {
    let value = UNSURE;
    const diagnostics = this.bounded(next.span, () => { value = this.fixpoint(first, next, state => ({ names: new Map([[name, state]]) })).state; });
    return { value, diagnostics };
  }
  /** What a generated row can be: `first`, or an element of the array `rows`. */
  rows(first: Missing, rows: Expr): { value: Missing; diagnostics: Diagnostic[] } {
    let value = UNSURE;
    const diagnostics = this.bounded(rows.span, () => { value = this.join(first, this.elementOf(this.value(rows, undefined))); });
    return { value, diagnostics };
  }
  /** Why field `name` of a record, written as `expr`, can't be written to an input; undefined when it is present. */
  field(record: Missing, name: string, expr: Expr | undefined, need: string): string | undefined {
    const v = this.fieldOf(record, name);
    if (v === PRESENT) return undefined;
    // Looking for the cause takes steps of its own, as for any host expression; without them, say only what is refused.
    let message = `the field "${clip(name)}" can be missing, and ${need}`;
    this.bounded(NOWHERE, () => { message = this.explain(expr, v, undefined, need); });
    return message;
  }
  private bounded(at: Span, run: () => void): Diagnostic[] {
    const saved = this.left;
    this.left = EXPRESSION_STEPS;
    const ends: (() => void)[] = [];
    try {
      for (const cache of this.caches) ends.push(cache.begin());
      const r = this.attempt(run);
      return r.done ? r.problems : [{ severity: 'error', span: at, message: `calc can't tell whether a number here can be missing: the check needs more than ${EXPRESSION_STEPS} steps` }];
    } finally { this.left = saved; for (const end of ends) end(); }
  }
  /** Runs an analysis with its own list of problems; `done` is false when it ran out of steps, or of JS stack. */
  private attempt(run: () => void): { done: boolean; problems: Diagnostic[] } {
    const outer = this.sink;
    const sink = this.sink = new Map();
    try {
      run();
      return { done: true, problems: [...sink.values()].map(p => ({ severity: 'error', span: p.span, message: text(p) })) };
    } catch (e) {
      if (!(e instanceof Exhausted) && !isStackOverflow(e)) throw e;
      return { done: false, problems: [] };
    } finally { this.sink = outer; }
  }

  private step(n = 1): void { if ((this.left -= n) < 0) throw new Exhausted(); }

  /* Abstract values. */

  private intern(key: string, make: (id: number) => Missing): Missing {
    let v = this.interned.get(key);
    if (!v) this.interned.set(key, v = make(this.nextId++));
    return v;
  }
  private numberOf(x: UserFunction | string): number {
    let n = this.numbers.get(x);
    if (n === undefined) this.numbers.set(x, n = this.nextNumber++);
    return n;
  }
  private arrayOf(of: Missing): Missing {
    return of === PRESENT ? PRESENT : this.intern(`[${of.id}`, id => ({ k: 'arr', id, of }));
  }
  private recordOf(fields: ReadonlyMap<string, Missing>): Missing {
    this.step(1 + fields.size);
    const kept = [...fields].filter(([, v]) => v !== PRESENT);
    if (!kept.length) return PRESENT;
    const key = kept.map(([name, v]) => `${this.numberOf(name)}:${v.id}`).sort().join();
    return this.intern(`{${key}`, id => ({ k: 'rec', id, fields: new Map(kept) }));
  }
  /** Either value: whatever can be missing in one can be missing. */
  private join(a: Missing, b: Missing): Missing {
    if (a === b || b === PRESENT) return a;
    if (a === PRESENT) return b;
    if (a === UNSURE || b === UNSURE) return UNSURE;
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    const done = this.joins.get(key);
    if (done) return done;
    this.step();
    let v = a; // values of different types are a type error, reported elsewhere
    if (a.k === 'arr' && b.k === 'arr') v = this.arrayOf(this.join(a.of, b.of));
    else if (a.k === 'rec' && b.k === 'rec') {
      const fields = new Map(a.fields);
      for (const [name, f] of b.fields) fields.set(name, this.join(fields.get(name) ?? PRESENT, f));
      v = this.recordOf(fields);
    }
    this.joins.set(key, v);
    return v;
  }
  private elementOf(v: Missing): Missing { return v.k === 'arr' ? v.of : v === UNSURE ? UNSURE : PRESENT; }
  private fieldOf(v: Missing, name: string): Missing { return v.k === 'rec' ? v.fields.get(name) ?? PRESENT : v === UNSURE ? UNSURE : PRESENT; }

  private lookup(name: string, env: Env): Missing {
    for (let scope = env; scope; scope = scope.parent) {
      this.step();
      const v = scope.names.get(name);
      if (v) return v;
    }
    return this.names.get(name) ?? PRESENT;
  }

  /* Problems. */

  private report(span: Span, message: string, through: readonly string[] = []): void {
    const key = keyOf(span);
    if (!this.sink.has(key)) this.sink.set(key, { span, text: message, through });
  }
  /** Reports `e` where a value that is there is needed. */
  private need(e: Expr, v: Missing, env: Env, need: string): void {
    if (v !== PRESENT) this.report(e.span, this.explain(e, v, env, need));
  }
  private explain(e: Expr | undefined, v: Missing, env: Env, need: string): string {
    if (e?.kind === 'none') return `none is a missing number, and ${need}`;
    const base = e && nameOf(e), path = clip(firstPath(v)), name = base && clip(base + path);
    const what = name ? `"${name}"` : e?.kind === 'field' && !path ? `the field "${clip(e.name)}"` : path.startsWith('.') ? `the field "${path.slice(1)}"` : path ? 'an element' : 'this number';
    if (v === UNSURE) return `calc can't tell whether ${what} can be missing, and ${need}`;
    let from = e && !base ? this.source(e, env) : undefined;
    if (e?.kind === 'ref' && !this.local(e.name, env)) from = this.causes.get(e.name);
    const written = from === undefined ? undefined : authored(from), cause = written && clip(written);
    return `${what} can be missing${cause && cause !== name ? ` because "${cause}" can be missing` : ''}, and ${need}; `
      + (name && !name.includes('[') ? `use ${name} ?? 0, or test isNone(${name}) first` : 'give it a value with ??, or name it and test isNone(name) first');
  }
  private local(name: string, env: Env): boolean {
    for (let scope = env; scope; scope = scope.parent) if (scope.names.has(name)) return true;
    return false;
  }
  /** The first name that can make `e` missing, for messages; it looks through arithmetic, built-ins and branches only. */
  private source(e: Expr, env: Env): string | undefined {
    this.step();
    const first = (list: readonly Expr[]): string | undefined => {
      for (const x of list) { const found = this.source(x, env); if (found !== undefined) return found; }
      return undefined;
    };
    switch (e.kind) {
      case 'ref': return this.lookup(e.name, env).k === 'missing' && authored(e.name) ? e.name : undefined;
      case 'neg': return this.source(e.arg, env);
      case 'bin': return ARITHMETIC.has(e.op) ? first([e.left, e.right]) : undefined;
      case 'coalesce': return this.source(e.right, env);
      case 'call': return e.target || e.fn === 'isNone' ? undefined : first(e.args);
      case 'array': return first(e.items);
      case 'if': return first(e.args.filter((_, i) => i % 2 === 1 || i === e.args.length - 1));
      default: return undefined;
    }
  }

  /* Expressions. */

  private value(e: Expr, env: Env): Missing {
    this.step();
    switch (e.kind) {
      case 'num': case 'str': case 'skip': return PRESENT;
      case 'none': return MISSING;
      case 'ref': return this.lookup(e.name, env);
      // A document array is read in document scope (#376).
      case 'arrayRef': return this.names.get(e.name) ?? PRESENT;
      case 'neg': return this.value(e.arg, env);
      case 'not': this.need(e.arg, this.value(e.arg, env), env, '"not" needs a number'); return PRESENT;
      case 'bin': return this.binary(e, env);
      case 'coalesce': {
        const left = this.value(e.left, env), right = this.value(e.right, env);
        return left === PRESENT ? PRESENT : right;
      }
      case 'if': return this.conditional(e, env);
      case 'call': return this.call(e, env);
      case 'block': {
        const names = new Map<string, Missing>();
        const inner: Env = { names, ...(env ? { parent: env } : {}) };
        for (const d of e.defs) {
          // A part of a record literal that nothing reads is kept only to check its names (#298). It is never
          // evaluated, and may have lost the condition it was written under, so it makes no decision here.
          const unread = d.scopeOnly || (d.name.startsWith(UNREAD) && !d.name.startsWith(`${UNREAD}pattern`));
          names.set(d.name, unread ? PRESENT : this.value(d.expr, inner));
        }
        return this.value(e.result, inner);
      }
      case 'record': return this.recordOf(new Map(e.fields.map(f => [f.name, this.value(f.expr, env)])));
      case 'field': return this.fieldOf(this.value(e.of, env), e.name);
      case 'with': {
        const base = this.value(e.base, env), rec = this.value(e.rec, env);
        if (base === UNSURE || rec === UNSURE) return UNSURE;
        const fields = new Map(base.k === 'rec' ? base.fields : []);
        // Each field of the right side replaces the base's, so a present one ends what was missing there.
        for (const name of e.rec.kind === 'record' ? e.rec.fields.map(f => f.name) : e.names ?? []) fields.delete(name);
        if (rec.k === 'rec') for (const [name, v] of rec.fields) fields.set(name, v);
        return this.recordOf(fields);
      }
      case 'array': {
        let of = PRESENT;
        for (const item of e.items) of = this.join(of, this.value(item, env));
        return this.arrayOf(of);
      }
      case 'index': {
        const of = this.value(e.of, env);
        this.need(e.index, this.value(e.index, env), env, 'an index needs a number');
        return this.elementOf(of);
      }
      case 'for': {
        const element = this.elementOf(this.value(e.source, env));
        let inner: Env = { names: new Map([[e.name, element]]), ...(env ? { parent: env } : {}) };
        if (e.filter) {
          this.need(e.filter, this.value(e.filter, inner), inner, 'a condition needs a number');
          inner = this.narrow(e.filter, true, inner);
        }
        return this.arrayOf(this.value(e.body, inner));
      }
      case 'loop': {
        const init = this.value(e.init, env), element = this.elementOf(this.value(e.over, env));
        const { state, step } = this.fixpoint(init, e.body, s => ({ names: new Map([[e.state, s], [e.name, element]]), ...(env ? { parent: env } : {}) }));
        // A fold over no elements is its initial value; a scan holds only the states after a step.
        return e.mode === 'scan' ? this.arrayOf(step) : state;
      }
    }
  }

  /**
   * What the state of a loop can be after any number of steps. Each round adds at least one place that
   * can be missing and a type has finitely many, so this ends; the rounds are charged like any other work.
   */
  private fixpoint(first: Missing, body: Expr, scope: (state: Missing) => Env): { state: Missing; step: Missing } {
    for (let state = first; ;) {
      const step = this.value(body, scope(state));
      const next = this.join(state, step);
      if (next === state) return { state, step };
      state = next;
    }
  }

  private binary(e: Extract<Expr, { kind: 'bin' }>, env: Env): Missing {
    if (e.op === 'and' || e.op === 'or') {
      const need = `"${e.op}" needs a number`;
      this.need(e.left, this.value(e.left, env), env, need);
      // The right side runs only when the left one is true (and) or false (or).
      const inner = this.narrow(e.left, e.op === 'and', env);
      this.need(e.right, this.value(e.right, inner), inner, need);
      return PRESENT;
    }
    const left = this.value(e.left, env), right = this.value(e.right, env);
    if (ARITHMETIC.has(e.op)) return this.join(left, right);
    if (e.op !== 'in' && (e.left.kind === 'none' || e.right.kind === 'none')) {
      const other = e.left.kind === 'none' ? e.right : e.left;
      const name = clip(nameOf(other) ?? '…'), test = `isNone(${name})`;
      this.report(e.span, `none can't be compared; use ${e.op === '!=' ? `not ${test}` : test} to test whether ${name === '…' ? 'a number' : name} is missing`);
      return PRESENT;
    }
    const need = `"${e.op}" can't compare a missing number`;
    this.need(e.left, left, env, need);
    this.need(e.right, right, env, need);
    return PRESENT;
  }

  private conditional(e: Extract<Expr, { kind: 'if' }>, env: Env): Missing {
    // No condition is decided here, not even a constant one: what can be missing is a property of the source.
    let result = PRESENT;
    for (let i = 0; i < e.args.length - 1; i += 2) {
      const condition = e.args[i]!;
      this.need(condition, this.value(condition, env), env, 'a condition needs a number');
      result = this.join(result, this.value(e.args[i + 1]!, this.narrow(condition, true, env)));
      env = this.narrow(condition, false, env);
    }
    return this.join(result, this.value(e.args[e.args.length - 1]!, env));
  }

  private call(e: Extract<Expr, { kind: 'call' }>, env: Env): Missing {
    const args = e.args.map(a => this.value(a, env));
    if (e.target) {
      const fn = e.target;
      let refused = false;
      for (let i = 0; i < Math.min(fn.moduleInputs ?? 0, args.length); i++) {
        // A module's input (#611) is an input: what a call gives it must be there.
        this.need(e.args[i]!, args[i]!, env, `the input "${clip(authored(fn.binders[i]!) ?? '')}" of ${clip(callName(e))} needs a value`);
        refused ||= args[i] !== PRESENT;
      }
      const { value, problem } = this.body(fn, args);
      // The result can still be missing; what the refused argument does in the module isn't reported again.
      if (problem && !refused) this.report(e.span, problem.text, [callName(e), ...problem.through]);
      return value;
    }
    if (e.fn === 'isNone' || e.fn === 'len') return PRESENT;
    // Text is never missing (#551), so `text` needs its number; `join` takes strings, which are always there.
    if (e.fn === 'join') return PRESENT;
    if (e.fn === 'text') { this.need(e.args[0]!, args[0]!, env, 'text needs a number'); return PRESENT; }
    if (e.fn === 'range') { e.args.forEach((a, i) => this.need(a, args[i]!, env, 'range needs numbers')); return PRESENT; }
    if (e.args.length === 1 && (e.fn === 'sum' || e.fn === 'mean' || e.fn === 'all' || e.fn === 'any' || args[0]!.k === 'arr')) {
      const xs = args[0]!;
      if (xs === PRESENT) return PRESENT;
      if (xs === UNSURE) { this.need(e.args[0]!, xs, env, `${e.fn} needs numbers`); return PRESENT; }
      const written = nameOf(e.args[0]!), name = written && clip(written), at = name ?? '…';
      this.report(e.args[0]!.span, `an element of ${name ? `"${name}"` : 'this array'} can be missing, and ${e.fn} needs numbers; leave the missing ones out first, such as ${e.fn}(for x in ${at} if not isNone(x) then x)`);
      return PRESENT;
    }
    // Any other built-in is missing when an argument is.
    return args.reduce((a, b) => this.join(a, b), PRESENT);
  }

  /** Where a function's body has problems of its own, found with every argument present. */
  private own(fn: UserFunction): ReadonlySet<string> {
    let own = this.owns.get(fn);
    if (!own) {
      const value = this.value(fn.body, { names: new Map(fn.binders.map(p => [p, PRESENT])) });
      own = new Set(this.sink.keys());
      this.calls.set(this.callKey(fn, fn.binders.map(() => PRESENT)), { value });
      this.owns.set(fn, own);
    }
    return own;
  }
  private callKey(fn: UserFunction, args: readonly Missing[]): string { return `${this.numberOf(fn)}(${args.map(a => a.id).join()}`; }
  /** A call's result for these arguments, and the first problem they cause in the body, if any. */
  private body(fn: UserFunction, args: readonly Missing[]): Called {
    this.step(1 + args.length);
    const outer = this.sink;
    try {
      // Problems found in here belong to the function, never to the caller's list.
      this.sink = new Map();
      const own = this.own(fn), key = this.callKey(fn, args);
      let done = this.calls.get(key);
      if (!done) {
        this.sink = new Map();
        const value = this.value(fn.body, { names: new Map(fn.binders.map((p, i) => [p, args[i] ?? PRESENT])) });
        const caused = [...this.sink].find(([at]) => !own.has(at));
        this.calls.set(key, done = { value, ...(caused ? { problem: caused[1] } : {}) });
      }
      return done;
    } finally { this.sink = outer; }
  }

  /* Tests. */

  /** The scope where `c` is `truth`: after `not isNone(x)`, x is present. x is a name, or a field read from one. */
  private narrow(c: Expr, truth: boolean, env: Env): Env {
    this.step();
    if (c.kind === 'not') return this.narrow(c.arg, !truth, env);
    if (c.kind === 'bin' && (c.op === 'and' || c.op === 'or')) return (c.op === 'and') === truth ? this.narrow(c.right, truth, this.narrow(c.left, truth, env)) : env;
    if (truth || c.kind !== 'call' || c.target || c.fn !== 'isNone' || c.args.length !== 1) return env;
    const path: string[] = [];
    let at = c.args[0]!;
    for (; at.kind === 'field'; at = at.of) path.unshift(at.name);
    if (at.kind !== 'ref') return env;
    const before = this.lookup(at.name, env), after = this.without(before, path);
    return after === before ? env : { names: new Map([[at.name, after]]), ...(env ? { parent: env } : {}) };
  }
  /** `v` where the number at `path` is present. */
  private without(v: Missing, path: readonly string[]): Missing {
    const [name, ...rest] = path;
    if (name === undefined) return v === MISSING || v === UNSURE ? PRESENT : v;
    if (v.k !== 'rec' || !v.fields.has(name)) return v;
    return this.recordOf(new Map(v.fields).set(name, this.without(v.fields.get(name)!, rest)));
  }
}

function text(p: Problem): string {
  if (!p.through.length) return p.text;
  const last = p.through[p.through.length - 1]!;
  return `in ${p.through[0]}(…)${p.through.length > 1 ? `, through ${last}(…)` : ''}: ${p.text}`;
}

const analyses = new WeakMap<Program, MissingAnalysis>();
/** Keeps the analysis `parse` made for its program and for the program's unsimplified source. */
export function keepAnalysis(program: Program, analysis: MissingAnalysis): void {
  analyses.set(program, analysis);
  if (program.source) analyses.set(program.source, analysis);
}
/** The analysis of a program's names; made again, in document order, for a program a host has copied. */
function analysisOf(program: Program): MissingAnalysis {
  let a = analyses.get(program);
  if (a) return a;
  a = new MissingAnalysis();
  if (program.optional) {
    const definitions = new Map((program.source ?? program).definitions.map(d => [d.name, d]));
    for (const [name, info] of program.names) {
      if (program.broken.has(name)) continue;
      const fn = info.kind === 'function' ? program.functions?.get(name) : undefined;
      const array = info.kind === 'array' ? program.arrays?.get(name) : undefined;
      const value = definitions.get(name);
      if (fn) a.defineFunction(fn);
      // An array input's expression only reads its own name.
      else if (array && !(array.kind === 'ref' && array.name === name)) a.define(name, array);
      else if (value?.kind === 'value') a.define(name, value.expr);
    }
  }
  keepAnalysis(program, a);
  return a;
}
/** The analysis to check a host's expressions with, or undefined when neither the document nor `texts` mention `none`. */
export function missingIn(program: Program, ...texts: readonly (string | undefined)[]): MissingAnalysis | undefined {
  return program.optional || texts.some(t => t !== undefined && mentionsNone(t)) ? analysisOf(program) : undefined;
}
