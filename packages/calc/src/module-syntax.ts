/** Reads a local library, `module name { … export { … } }` (#611): its imports, members and exports. module-lowering.ts turns them into definitions. */
import { MAX_ARRAY_LENGTH } from './builtins.js';
import type { Declarations } from './declarations.js';
import { ExprParser } from './expression-parser.js';
import { constraintType, type WrittenConstraint } from './input-constraints.js';
import type { Token } from './lexer.js';
import { lowerModule } from './module-lowering.js';
import { parseInstance } from './module-instance.js';
import { checkName, join, ParseError } from './parse-error.js';
import { MAX_FIELDS } from './records.js';
import type { Statement, StatementOf } from './statement.js';
import { parseStatement } from './statement-parser.js';
import { isOp, isWord } from './token-cursor.js';
import type { Calculator, CalculatorLiteral, Expr, Span } from './types.js';

export type ModuleMember = StatementOf<'function' | 'value' | 'input'>;

/** A module as written. */
export type ModuleSource = {
  readonly name: string;
  readonly nameSpan: Span;
  /** From `module` to its `}`, which is at `close`. */
  readonly span: Span;
  readonly close: Span;
  /** The earlier modules its definitions can read. */
  readonly imports: ReadonlySet<string>;
  /** Its inputs and definitions, in written order. */
  readonly members: ReadonlyMap<string, ModuleMember>;
  /** The default of each input. One that is not a plain number is a definition in `literals`, which calls share. */
  readonly defaults: ReadonlyMap<string, CalculatorLiteral>;
  readonly literals: readonly Statement[];
  /** The members it exports, and where the export names them. At least one. */
  readonly exports: ReadonlyMap<string, Span>;
};

/** `module name { … }` or `module name = other with { … }`, at `module`: the definitions it makes. They are added to `scope` only when it has no error. */
export function parseModule(outer: ExprParser, scope: Declarations): Statement[] {
  const start = outer.next().span;
  const id = outer.next();
  if (id.t !== 'name') throw new ParseError('expected a module name', id.span);
  const name = id.value;
  checkName(name, id.span);
  if (scope.names.has(name)) throw new ParseError(`"${name}" is already defined`, id.span);
  outer.continueLine();
  if (isOp(outer.peek(), '=')) return parseInstance(outer, name, id.span, start, scope);
  outer.expectOp('{');
  const { body, close } = moduleBody(outer, id.span);
  return lowerModule({ name, nameSpan: id.span, span: join(start, close), close, ...readMembers(outer, body, name, close, scope) }, scope);
}

/** The tokens up to the `}` of the module, at `close`, where `outer` then is. */
function moduleBody(outer: ExprParser, nameSpan: Span): { body: Token[]; close: Span } {
  const begin = outer.pos;
  let depth = 1;
  while (outer.peek().t !== 'eof') {
    const t = outer.next();
    if (isOp(t, '{')) depth++;
    if (isOp(t, '}') && --depth === 0) break;
  }
  if (depth) throw new ParseError('missing "}" after module', nameSpan);
  if (!outer.atStatementEnd()) throw new ParseError('expected a new statement after module', outer.peek().span);
  const close = outer.prev().span;
  const body = outer.slice(begin, outer.pos - 1);
  body.push({ t: 'eof', span: close });
  return { body, close };
}

function readMembers(outer: ExprParser, body: readonly Token[], name: string, close: Span, scope: Declarations): Pick<ModuleSource, 'imports' | 'members' | 'defaults' | 'literals' | 'exports'> {
  // A module sees only the calculators it imports.
  const linked = new Map<string, Calculator>();
  const p = new ExprParser(body, { ...outer.context, calculators: linked });
  const imports = new Set<string>();
  const members = new Map<string, ModuleMember>();
  const defaults = new Map<string, CalculatorLiteral>();
  const literals: Statement[] = [];
  let exports: ReadonlyMap<string, Span> = new Map();
  for (;;) {
    while (p.peek().t === 'nl' || p.peek().t === 'sep') p.next();
    const t = p.peek();
    if (t.t === 'eof') break;
    const next = p.at(p.pos + 1);
    if (exports.size) throw new ParseError('export must end the module', t.span);
    if (isWord(t, 'import') && next.t === 'name') {
      if (members.size || imports.has(next.value) || !scope.isModule(next.value))
        throw new ParseError('import an earlier local module once, before definitions', next.span);
      imports.add(next.value);
      const imported = scope.calculators.get(next.value);
      if (imported && imported.target !== next.value) throw new ParseError('bound instances belong to the document scope', next.span);
      if (imported) linked.set(next.value, imported);
      p.pos += 2;
    } else if (isWord(t, 'export') && isOp(next, '{')) {
      p.pos += 2;
      exports = readExports(p, members);
    } else {
      if (isWord(t, 'module') && next.t === 'name') throw new ParseError('nested modules are not supported', t.span);
      const d = parseStatement(p, imports, true);
      if (Array.isArray(d) || (d.kind !== 'value' && d.kind !== 'function' && d.kind !== 'input'))
        throw new ParseError('expected a module input, value or function', t.span);
      if (d.kind === 'input') {
        const { value, literal } = inputDefault(d, name, defaults.size);
        defaults.set(d.name, value);
        if (literal) literals.push(literal);
      }
      if (members.has(d.name) || imports.has(d.name)) throw new ParseError(`duplicate module member "${d.name}"`, d.nameSpan);
      members.set(d.name, d);
    }
    if (!p.atStatementEnd()) throw new ParseError('expected a new statement in module', p.peek().span);
  }
  if (!exports.size) throw new ParseError('module needs export { … }', close);
  return { imports, members, defaults, literals, exports };
}

/** The names of `export { a, b }`, after its `{`. */
function readExports(p: ExprParser, members: ReadonlyMap<string, ModuleMember>): Map<string, Span> {
  const exports = new Map<string, Span>();
  for (;;) {
    p.continueLine();
    const key = p.next();
    if (key.t !== 'name' || !members.has(key.value)) throw new ParseError('expected a defined module member to export', key.span);
    if (exports.has(key.value)) throw new ParseError(`duplicate export "${key.value}"`, key.span);
    exports.set(key.value, key.span);
    p.continueLine();
    if (!isOp(p.peek(), ',')) break;
    p.next();
  }
  p.expectOp('}');
  return exports;
}

/** What a call passes for an input it doesn't give: a number, or the key of a definition (`literal`) with any other value. `count`: the inputs before it. */
function inputDefault(d: StatementOf<'input'>, module: string, count: number): { value: CalculatorLiteral; literal?: Statement } {
  const v = d.default;
  if (d.range || d.domain) throw new ParseError('module inputs do not yet support ranges or domains', v.span);
  if (count >= MAX_FIELDS) throw new ParseError(`at most ${MAX_FIELDS} module inputs`, d.nameSpan);
  checkModuleLiteral(v, d.constraint);
  if (v.kind === 'num') return { value: v.value };
  if (v.kind === 'neg' && v.arg.kind === 'num') return { value: -v.arg.value };
  // Resolve this value once in document scope. Repeated calls share it
  // even for large nested arrays. The key cannot be authored in Calc.
  const key = `${module}::default::${d.name}`;
  return {
    value: d.constraint ? { key, declared: constraintType(d.constraint) } : { key },
    literal: { kind: 'value', name: key, nameSpan: d.nameSpan, expr: v, span: d.span },
  };
}

/** Defaults are data, never computations or references to the caller. A literal
 * or its declared shape must determine every array element type. */
function checkModuleLiteral(e: Expr, shape?: WrittenConstraint): void {
  if (shape) {
    const kind = e.kind === 'str' ? 'string' : e.kind === 'num' || (e.kind === 'neg' && e.arg.kind === 'num') ? 'number' : e.kind;
    if (shape.kind !== kind) throw new ParseError(`module default must match the declared ${shape.kind} shape`, e.span);
  }
  if (e.kind === 'str' || e.kind === 'num' || (e.kind === 'neg' && e.arg.kind === 'num')) return;
  if (e.kind === 'array') {
    if (!e.items.length && !shape) throw new ParseError('an empty module default needs an element type', e.span);
    if (e.items.length > MAX_ARRAY_LENGTH) throw new ParseError(`a module default array can have at most ${MAX_ARRAY_LENGTH} elements`, e.span);
    for (const item of e.items) checkModuleLiteral(item, shape?.kind === 'array' ? shape.element : undefined);
    return;
  }
  if (e.kind === 'record') {
    const fields = shape?.kind === 'record' ? shape.fields : undefined;
    if (fields && e.fields.length !== fields.size) throw new ParseError('module default must have exactly the declared fields', e.span);
    for (const field of e.fields) {
      if (fields && !fields.has(field.name)) throw new ParseError(`unexpected field "${field.name}" in module default`, field.nameSpan);
      checkModuleLiteral(field.expr, fields?.get(field.name));
    }
    return;
  }
  throw new ParseError(e.kind === 'none' ? 'an input always has a value, so a module default can\'t be none' : 'module inputs require literal data', e.span);
}
