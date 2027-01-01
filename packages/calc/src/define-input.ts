/** Defines an input (#86, #566, #578): checks its default, range, domain and constraint, which must be constants, and adds it to the program. */
import { checkConstraint, formatDomain, replaceLists, type InputConstraint } from './input-constraints.js';
import type { InputConstants } from './input-constants.js';
import { checkDomain, type Domain } from './input-domain.js';
import type { InputTemplate } from './input-template.js';
import type { LocalUses } from './local-uses.js';
import type { MissingAnalysis } from './missing.js';
import type { ProgramDraft } from './program-draft.js';
import { checkedValue, sameInput } from './record-input.js';
import { isArrayType } from './records.js';
import type { StatementCheck } from './statement-check.js';
import type { StatementOf } from './statement.js';
import { MAX_ARRAY_INPUT_LENGTH, MAX_ARRAY_INPUT_TOTAL, MAX_CONSTRAINT_VALUES, MAX_STRING_BYTES, type ArrayCell, type ArrayNormalizer, type Diagnostic, type Expr, type InputArray, type InputRecord, type InputValue, type Range, type Span } from './types.js';

type Input = StatementOf<'input'>;

/** What defining a statement needs besides the statement. */
export type DefinitionTools = {
  readonly draft: ProgramDraft;
  readonly constants: InputConstants;
  readonly missing: MissingAnalysis | undefined;
  readonly uses: LocalUses;
  /** The host's rules for the inputs it binds to a selection control. */
  readonly bindings: ReadonlyMap<string, ArrayNormalizer> | undefined;
  /** Diagnostics of the definition of `name`. */
  report(found: readonly Diagnostic[], name: string): void;
};

/** What an input's metadata is, all of it constant. After a problem it can be incomplete. */
type Metadata = {
  /** The default, or the value of each of its leaves or members. */
  values: readonly (number | string | undefined)[];
  range?: Range | undefined;
  domain?: Domain | undefined;
  constraint?: InputConstraint | undefined;
  /** The hull of each numeric list in the constraint, by the path of its leaf. */
  hulls: ReadonlyMap<string, Range>;
};

/** `check` has no problems yet; every problem found here is reported, and then the input is broken. */
export function defineInput(r: Input, check: StatementCheck, tools: DefinitionTools): void {
  const meta = readMetadata(r, check, tools);
  if (r.text) return defineText(r, meta, check.problems, tools);
  if (r.template) return defineStructured(r, r.template, meta, check.problems, tools);
  if (r.cell && r.default.kind === 'array') return defineNumberList(r, r.cell, r.default.items, meta, check.problems, tools);
  return defineNumber(r, meta, check.problems, tools);
}

function readMetadata(r: Input, check: StatementCheck, tools: DefinitionTools): Metadata {
  const { problems } = check;
  // An array input (#86) checks each member of its default as a scalar default is checked.
  const members = r.cell && r.default.kind === 'array' ? r.default.items : undefined;
  if (members && members.length > MAX_ARRAY_INPUT_LENGTH)
    problems.push({ severity: 'error', span: r.default.span, message: `an array input can have at most ${MAX_ARRAY_INPUT_LENGTH} members; the default has ${members.length}` });
  else checkMetadata(r, members ?? r.template?.leaves.map(([, expr]) => expr) ?? [r.default], check, tools);
  tools.report(check.warnings, r.name);
  if (problems.length) return { values: [], hulls: new Map() };
  const { constants } = tools;
  const values = r.text ? [constants.text(r.default, problems)]
    : r.template ? r.template.leaves.map(([path, e], i) => r.template!.text.has(i) ? constants.text(e, problems) : constants.number(e, `default for ${path}`, problems))
    : (members ?? [r.default]).map(e => constants.number(e, members ? 'default member' : 'default', problems));
  const min = r.range && constants.number(r.range.min, 'range start', problems);
  const max = r.range && constants.number(r.range.max, 'range end', problems);
  const domain = r.domain && !problems.length ? readDomain(r, r.domain, problems, tools) : undefined;
  return { values, domain, range: min !== undefined && max !== undefined ? { min, max } : undefined, ...readConstraint(r, problems, tools) };
}

/**
 * Validate all source references before simplifying lazy branches. Only preceding definitions are visible; an input
 * default is never a fact. `defaults`: the parts of the default.
 */
function checkMetadata(r: Input, defaults: readonly Expr[], check: StatementCheck, { draft, missing, uses }: DefinitionTools): void {
  const ends = r.range ? [r.range.min, r.range.max] : [];
  const lists: Expr[] = r.domain ? [r.domain] : [];
  if (r.constraint) replaceLists(r.name, r.constraint, list => { lists.push(list.expr); return list; });
  for (const expr of [...defaults, ...ends, ...lists]) {
    const reads = check.read(expr, uses.of(r.name));
    check.checkCalls(reads);
    check.checkNesting(draft.bind(expr), reads);
    check.checkNames(reads);
  }
  // An input always has a value (#547): neither its default nor its range or domain can be missing.
  if (!missing || check.problems.length) return;
  const require = (exprs: readonly Expr[], need: string): void => { for (const e of exprs) check.problems.push(...missing.require(draft.bind(e), need)); };
  require(defaults, 'an input always has a value');
  require(ends, 'a range needs numbers');
  require(lists, 'a domain lists numbers');
}

/**
 * The constant values a domain lists. Numeric domains supply analysis bounds. String and record domains use exact choices.
 */
function readDomain(r: Input, expr: Expr, problems: Diagnostic[], { constants, report }: DefinitionTools): Domain | undefined {
  const type = r.template?.type;
  const listed = constants.list(expr, r.text === true || r.template !== undefined, problems);
  const warnings: Diagnostic[] = [];
  const domain = listed && checkDomain(listed, expr, problems, warnings, type && !isArrayType(type) ? { name: r.name, shape: type } : undefined);
  report(warnings, r.name);
  return domain;
}

/** The constraint with the values of the lists inside it (#578). */
function readConstraint(r: Input, problems: Diagnostic[], { constants, report }: DefinitionTools): Pick<Metadata, 'constraint' | 'hulls'> {
  const hulls = new Map<string, Range>();
  let allowed = 0;
  const read = (expr: Expr, path: string): InputConstraint | undefined => {
    const listed = constants.list(expr, true, problems);
    const warnings: Diagnostic[] = [];
    const domain = listed && checkDomain(listed, expr, problems, warnings);
    report(warnings, r.name);
    if (!domain) return undefined;
    const values = domain.numbers ?? domain.choices;
    if ((allowed += values.length) > MAX_CONSTRAINT_VALUES) {
      problems.push({ severity: 'error', span: expr.span, message: `the lists in the constraint of "${r.name}" can hold at most ${MAX_CONSTRAINT_VALUES} values together` });
      return undefined;
    }
    if (typeof values[0] === 'string') return { kind: 'string', size: { min: 0, max: MAX_STRING_BYTES }, values: new Set(values as readonly string[]) };
    const numbers = values as readonly number[];
    const range = hullOf(numbers);
    hulls.set(path, range);
    return { kind: 'number', range, values: new Set(numbers) };
  };
  const constraint = r.constraint && replaceLists(r.name, r.constraint, ({ expr }, path): InputConstraint => (problems.length ? undefined : read(expr, path)) ?? { kind: 'number' });
  return { constraint, hulls };
}

const hullOf = (numbers: readonly number[]): Range => ({ min: Math.min(...numbers), max: Math.max(...numbers) });

const addBroken = (r: Input, kind: 'input' | 'array' | 'record', problems: readonly Diagnostic[], { draft, report }: DefinitionTools, parts?: Iterable<readonly [string, 'value' | 'array']>): void => {
  report(problems, r.name);
  draft.addBroken(r.name, kind, r.nameSpan, problems, parts);
};

function defineText(r: Input, { values: [value], domain, constraint }: Metadata, problems: Diagnostic[], tools: DefinitionTools): void {
  const choices = domain?.choices as readonly string[] | undefined;
  if (typeof value === 'string' && !problems.length) {
    const issue = constraint && checkConstraint(r.name, value, constraint);
    if (issue || (choices && !choices.includes(value))) problems.push({ severity: 'error', span: r.default.span, message: issue ?? 'default is outside the string domain' });
  }
  if (typeof value !== 'string' || problems.length) return addBroken(r, 'input', problems, tools);
  tools.draft.addInput({ kind: 'input', text: true, name: r.name, default: value, span: r.span, deps: new Set(), ...(choices ? { choices } : {}), ...(constraint ? { constraint } : {}) }, r.nameSpan);
}

function defineNumber(r: Input, { values: [value], range: written, domain }: Metadata, problems: Diagnostic[], tools: DefinitionTools): void {
  const bounds = constantBounds(r, written, domain?.numbers, problems);
  const { range, domain: numbers } = bounds;
  const def = value as number | undefined;
  if (def !== undefined && numbers) { if (!numbers.includes(def)) problems.push({ severity: 'error', span: r.default.span, message: `the default ${def} is not in the domain ${formatDomain(numbers)}` }); }
  else if (def !== undefined && range && (def < range.min || def > range.max)) problems.push({ severity: 'error', span: r.nameSpan, message: `the default ${def} is outside ${range.min}..${range.max}` });
  if (problems.length || def === undefined) return addBroken(r, 'input', problems, tools);
  tools.draft.addInput({ kind: 'input', name: r.name, default: def, ...bounds, span: r.span, deps: new Set() }, r.nameSpan);
}

/** A domain's hull is its range (#566): analyses that read ranges see its smallest and largest value. */
function constantBounds(r: Input, written: Range | undefined, domain: readonly number[] | undefined, problems: Diagnostic[]): { range?: Range; domain?: readonly number[] } {
  if (written && written.min > written.max) problems.push({ severity: 'error', span: r.range!.min.span, message: `the range ${written.min}..${written.max} is empty` });
  const range = written ?? (domain && hullOf(domain));
  return { ...(range ? { range } : {}), ...(domain ? { domain } : {}) };
}

/** A list of numbers (#86), whose `members` are written at these places. */
function defineNumberList(r: Input, cell: ArrayCell, members: readonly Expr[], { values, range, domain, constraint }: Metadata, problems: Diagnostic[], tools: DefinitionTools): void {
  const { draft, bindings } = tools;
  const bounds = constantBounds(r, range, domain?.numbers, problems);
  const normalize = bindings?.get(r.name);
  // Check constraints in source order before a selection binding sorts the members.
  if (!problems.length && constraint) {
    let at = r.default.span;
    const error = checkConstraint(r.name, values as number[], constraint, path => {
      const index = /\[(\d+)\]$/.exec(path)?.[1];
      if (index !== undefined) at = members[Number(index)]?.span ?? at;
    });
    if (error) problems.push({ severity: 'error', span: at, message: error });
  }
  const chosen = problems.length ? undefined : chooseMembers(members, values as readonly number[], bounds, problems, normalize);
  if (chosen && !draft.hasRoomFor(chosen)) problems.push({ severity: 'error', span: r.default.span, message: TOO_MANY_MEMBERS });
  if (problems.length || !chosen) return addBroken(r, 'array', problems, tools);
  draft.addInputArray(r.name, r.nameSpan, 'array', cell);
  draft.addStructuredInput({ name: r.name, default: chosen, ...(constraint ? { constraint } : {}), ...(normalize ? { normalize } : {}), ...bounds, span: r.span });
}

const TOO_MANY_MEMBERS = `array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} members in one document`;

/** Preserve member order and repetitions unless the host explicitly binds this input (`normalize`). */
function chooseMembers(members: readonly Expr[], values: readonly number[], { range, domain }: { range?: Range; domain?: readonly number[] }, problems: Diagnostic[], normalize?: ArrayNormalizer): readonly number[] | undefined {
  const out = values.map(v => v === 0 ? 0 : v);
  out.forEach((value, i) => {
    const { span } = members[i]!;
    if (domain) { if (!domain.includes(value)) problems.push({ severity: 'error', span, message: `the default member ${value} is not in the domain ${formatDomain(domain)}` }); }
    else if (range && (value < range.min || value > range.max)) problems.push({ severity: 'error', span, message: `the default member ${value} is outside ${range.min}..${range.max}` });
  });
  if (problems.length) return undefined;
  const problem = normalize?.(out);
  if (problem) {
    problems.push({ severity: 'error', span: members[problem.index]!.span, message: problem.message });
    return undefined;
  }
  return Object.freeze(out);
}

/** A record, or an array of anything but numbers alone. Its value is put together from its leaves, then checked as a whole. */
function defineStructured(r: Input, template: InputTemplate, meta: Metadata, problems: Diagnostic[], tools: DefinitionTools): void {
  const { type, text, spans, numeric, arrays, nested } = template;
  const { draft } = tools;
  const value = structuredValue(r, template, meta, problems, tools);
  if (value === undefined || problems.length)
    return addBroken(r, isArrayType(type) ? 'array' : 'record', problems, tools, [...[...numeric.keys()].map(path => [path, 'value'] as const), ...[...arrays.keys()].map(path => [path, 'array'] as const)]);
  const { constraint } = meta;
  const choices = meta.domain?.choices;
  const common = { name: r.name, span: r.span, ...(constraint ? { constraint } : {}) };
  if (isArrayType(type)) {
    const normalize = tools.bindings?.get(r.name);
    draft.addStructuredInput({ ...common, type, ...(normalize ? { normalize } : {}), ...(choices ? { choices: choices as readonly string[] } : {}), default: value as InputArray });
  } else {
    draft.addRecord(r.name, r.nameSpan, type, nested);
    draft.addStructuredInput({ ...common, ...(choices ? { choices: choices as readonly InputRecord[] } : {}), shape: type, default: value as InputRecord });
  }
  for (const [name, { index, range = meta.hulls.get(name) }] of numeric) {
    const span = spans.get(name)!;
    const leaf = { kind: 'input' as const, record: r.name, name, span, deps: new Set<string>() };
    draft.addInput(text.has(index) ? { ...leaf, text: true, default: meta.values[index] as string } : { ...leaf, default: meta.values[index] as number, ...(range ? { range } : {}) }, span);
  }
  for (const [name, array] of arrays) draft.addInputArray(name, name === r.name ? r.nameSpan : spans.get(name)!, array.type, array.cell);
}

/** The default of a structured input, checked against its constraint, its domain and the host's rule; undefined with a problem. */
function structuredValue(r: Input, { type, spans, build }: InputTemplate, { values, constraint, domain }: Metadata, problems: Diagnostic[], { draft, bindings }: DefinitionTools): InputValue | undefined {
  const report = (message: string, path = r.name): undefined => { problems.push({ severity: 'error', span: spans.get(path) ?? r.default.span, message }); };
  const normalize = bindings?.get(r.name);
  if (normalize && (type !== 'strings' || !normalize.strings))
    report('selection controls require an array of numbers' + (normalize.strings ? ' or strings' : ''));
  if (problems.length) return undefined;
  const value = checkedValue(r.name, type, build(values as (string | number)[]));
  if (typeof value === 'string') return report(value);
  if (constraint) {
    let at = r.name;
    const error = checkConstraint(r.name, value, constraint, path => { at = path; });
    if (error) report(error, at);
  }
  const choices = domain?.choices;
  if (choices && type === 'strings') {
    if ((value as readonly string[]).some(item => !(choices as readonly string[]).includes(item))) report('default member is outside the string domain');
  } else if (choices && !choices.some(item => sameInput(item, value))) report('default is outside the record domain');
  const chosen = normalize?.strings && !problems.length ? chooseStrings(value as readonly string[], normalize.strings, (message, index) => report(message, `${r.name}[${index}]`)) ?? value : value;
  if (!draft.hasRoomFor(chosen)) report(TOO_MANY_MEMBERS);
  return chosen;
}

/** The members in the order of the selection control that the host binds. Undefined when one is invalid. */
function chooseStrings(value: readonly string[], rule: NonNullable<ArrayNormalizer['strings']>, report: (message: string, index: number) => void): readonly string[] | undefined {
  const items = [...value];
  const problem = rule(items);
  if (!problem) return Object.freeze(items);
  report(problem.message, problem.index);
  return undefined;
}
