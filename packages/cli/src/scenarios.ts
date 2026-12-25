import {
  checkInputValue, createSession, inputMembers, pageStepsUsed, DEFAULT_LIMITS, MAX_ARRAY_INPUT_TOTAL,
  MAX_HOST_ITEMS, MAX_STRING_RESULT_BYTES, utf8Bytes,
  type InputValue, type Program, type Session,
} from '@vchernoy/calc';

type Json = null | number | string | Json[] | JsonMap;
type JsonMap = { [name: string]: Json };
const map = (v: Json | undefined): v is JsonMap => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (v: JsonMap, name: string) => Object.prototype.hasOwnProperty.call(v, name);
const MAX_DEPTH = 32;
const MAX_SCENARIOS = 32;
const MAX_ENTRIES = 64;
export const SCENARIO_LIMITS = { ...DEFAULT_LIMITS, maxPageSteps: 10_000_000 };

class SchemaError extends Error {}
const invalid = (message: string): never => { throw new SchemaError(message); };

/** Strict JSON with bounded depth/work and duplicate decoded keys rejected at every level.
 * Use JSON.parse only for individual strings, never for objects that could conceal duplicate keys. */
function parseJson(source: string): Json {
  let i = 0, nodes = 0;
  const whitespace = /[\x20\t\r\n]*/y;
  const string = /"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
  const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  const take = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = i;
    const token = pattern.exec(source)?.[0];
    if (token !== undefined) i += token.length;
    return token;
  };
  const ws = () => { take(whitespace); };
  const accept = (c: string) => { ws(); if (source[i] !== c) return false; i++; return true; };
  const require = (c: string) => { if (!accept(c)) invalid('Malformed scenario JSON.'); };
  const readString = (): string => {
    const token = take(string);
    if (token === undefined) return invalid('Malformed scenario JSON string.');
    const value: string = JSON.parse(token);
    if (/[\uD800-\uDFFF]/u.test(value) || utf8Bytes(value) > MAX_STRING_RESULT_BYTES)
      return invalid('Scenario JSON string is invalid or too large.');
    return value;
  };
  const read = (depth: number): Json => {
    if (depth > MAX_DEPTH || ++nodes > MAX_HOST_ITEMS) return invalid('Scenario JSON exceeds the nesting or item limit.');
    ws();
    if (accept('{')) {
      const out: JsonMap = Object.create(null);
      if (accept('}')) return out;
      do {
        ws();
        if (++nodes > MAX_HOST_ITEMS) return invalid('Scenario JSON exceeds the item limit.');
        const key = readString();
        if (own(out, key)) return invalid('Duplicate scenario JSON key.');
        require(':');
        out[key] = read(depth + 1);
      } while (accept(','));
      require('}');
      return out;
    }
    if (accept('[')) {
      const out: Json[] = [];
      if (accept(']')) return out;
      do { out.push(read(depth + 1)); } while (accept(','));
      require(']');
      return out;
    }
    if (source[i] === '"') return readString();
    if (source.startsWith('null', i)) { i += 4; return null; }
    const token = take(number);
    if (token !== undefined && Number.isFinite(Number(token))) return Number(token);
    return invalid('Scenario JSON needs finite numbers, strings, arrays, records or null; booleans are not supported.');
  };
  const value = read(0);
  ws();
  if (i !== source.length) return invalid('Malformed scenario JSON.');
  return value;
}

type Scenario = { name: string; set: JsonMap; expect?: JsonMap; rejects?: string[]; tolerance: number };
const validName = (v: Json | undefined): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 256;
const noNull = (v: Json): boolean => v !== null && (typeof v !== 'object' || Object.values(v).every(noNull));
const validMap = (v: Json | undefined): v is JsonMap => map(v) && Object.keys(v).length <= MAX_ENTRIES && Object.keys(v).every(validName);

export function parseScenarios(source: string): Scenario[] | string {
  try {
    const root = parseJson(source);
    if (!map(root) || Object.keys(root).length !== 2 || root.version !== 1 || !Array.isArray(root.scenarios)
      || !root.scenarios.length || root.scenarios.length > MAX_SCENARIOS)
      return invalid('Scenario file needs version 1 and 1–32 scenarios.');
    const names = new Set<string>();
    return root.scenarios.map((item, index) => {
      const bad = (message: string): never => invalid(`Scenario ${index + 1}: ${message}`);
      if (!map(item) || Object.keys(item).some(k => !['name', 'set', 'expect', 'rejects', 'tolerance'].includes(k)))
        return bad('unknown or missing schema fields.');
      const { name, set, expect, rejects, tolerance = 0 } = item;
      if (!validName(name) || names.has(name)) return bad('name must be nonempty, unique and at most 256 characters.');
      names.add(name);
      if (!validMap(set) || !Object.values(set).every(noNull)) return bad('set must be a map of up to 64 typed non-null inputs.');
      if (own(item, 'expect') === own(item, 'rejects')) return bad('requires exactly one of expect or rejects.');
      if (typeof tolerance !== 'number' || tolerance < 0) return bad('tolerance must be a nonnegative finite number.');
      if (own(item, 'expect')) {
        if (!validMap(expect) || !Object.keys(expect).length) return bad('expect must name 1–64 results.');
        return { name, set, expect, tolerance };
      }
      if (own(item, 'tolerance')) return bad('tolerance applies only to expectations.');
      if (!Array.isArray(rejects) || !rejects.length || rejects.length > MAX_ENTRIES || !rejects.every(validName)
        || new Set(rejects).size !== rejects.length || rejects.some(k => !own(set, k)))
        return bad('rejects must contain 1–64 distinct input names from set.');
      return { name, set, rejects, tolerance };
    });
  } catch (error) { return error instanceof SchemaError ? error.message : 'Cannot parse scenario JSON.'; }
}

export type ScenarioProblem = { field?: string; message: string };
export type ScenarioResult = { name: string; status: 'passed' | 'failed' | 'skipped'; problems: ScenarioProblem[] };

function matchResult(session: Session, name: string, expected: Json, tolerance: number, budget: CompareBudget): string | undefined {
  const compare = (actual: unknown, wanted: Json, depth: number): string | undefined => {
    if (!budget.take(depth)) return 'Result comparison limit exceeded.';
    if (typeof wanted === 'number') return typeof actual === 'number' && Number.isFinite(actual)
      && Math.abs(actual - wanted) <= tolerance ? undefined : 'Numeric result differs.';
    if (wanted === null || typeof wanted === 'string') return actual === wanted ? undefined : 'Result differs in value or type.';
    if (Array.isArray(wanted)) {
      if (!Array.isArray(actual) || actual.length !== wanted.length) return 'Array result differs in type or length.';
      for (let i = 0; i < wanted.length; i++) {
        const problem = compare(actual[i], wanted[i]!, depth + 1);
        if (problem) return problem;
      }
      return undefined;
    }
    if (!actual || typeof actual !== 'object' || Array.isArray(actual) || Object.keys(actual).length !== Object.keys(wanted).length)
      return 'Record result differs in type or fields.';
    for (const key of Object.keys(wanted)) {
      if (!Object.prototype.hasOwnProperty.call(actual, key)) return 'Record result differs in fields.';
      const problem = compare((actual as Record<string, unknown>)[key], wanted[key]!, depth + 1);
      if (problem) return problem;
    }
    return undefined;
  };
  const read = (path: string, wanted: Json, depth: number): string | undefined => {
    if (!budget.take(depth)) return 'Result comparison limit exceeded.';
    const actual = session.get(path);
    if (!actual) return 'No readable result.';
    if (actual.kind === 'error') return 'Formula evaluation failed.';
    if (actual.kind === 'record') {
      if (!map(wanted) || actual.fields.length !== Object.keys(wanted).length || actual.fields.some(f => !own(wanted, f)))
        return 'Record result differs in type or fields.';
      for (const field of actual.fields) {
        const problem = read(`${path}.${field}`, wanted[field]!, depth + 1);
        if (problem) return problem;
      }
      return undefined;
    }
    // Charge the returned array's full materialized size, even on a quick mismatch.
    // Otherwise many length/type mismatches could retain large cached results without
    // consuming the command budget. A failing charge stops all further reads.
    if (actual.kind === 'array' && !budget.measure(actual.items, depth)) return 'Result comparison limit exceeded.';
    return compare(actual.kind === 'none' ? null : actual.kind === 'array' ? actual.items : actual.value, wanted, depth);
  };
  return read(name, expected, 0);
}
class CompareBudget {
  private count = 0;
  take(depth: number) {
    if (++this.count <= MAX_HOST_ITEMS && depth <= MAX_DEPTH) return true;
    this.count = MAX_HOST_ITEMS;
    return false;
  }
  measure(value: unknown, depth: number): boolean {
    if (!this.take(depth)) return false;
    if (value === null || typeof value !== 'object') return true;
    for (const item of Object.values(value)) if (!this.measure(item, depth + 1)) return false;
    return true;
  }
}

/** The same Calc shape validator, with only domain rules stripped. Its hard input
 * resource limits remain in force. Never identify validation classes by error wording. */
function shapeOnly(program: Program): Program {
  return {
    ...program,
    inputs: program.inputs.map(({ range, domain, ...i }) => i),
    textInputs: (program.textInputs ?? []).map(({ choices, constraint, ...i }) => i),
    arrayInputs: (program.arrayInputs ?? []).map(({ choices, constraint, range, domain, normalize, ...i }) => i),
    recordInputs: (program.recordInputs ?? []).map(({ choices, constraint, ...i }) => i),
  };
}

export function skippedScenarios(scenarios: Scenario[]): ScenarioResult[] {
  return scenarios.map(({ name }) => ({ name, status: 'skipped', problems: [] }));
}

/** Called within the command's shared Calc page budget; no partial failed session escapes. */
export function runScenarios(program: Program | undefined, scenarios: Scenario[]): ScenarioResult[] {
  const shape = program && shapeOnly(program);
  const budget = new CompareBudget();
  return scenarios.map(({ name, set, expect, rejects, tolerance }) => {
    const problems: ScenarioProblem[] = [];
    const problem = (message: string, field?: string) => problems.push(field === undefined ? { message } : { field, message });
    const finish = (): ScenarioResult => ({ name, status: problems.length ? 'failed' : 'passed', problems });
    if (pageStepsUsed() >= 1) { problem('Calc command work limit exceeded.'); return finish(); }
    if (!program || !shape) { problem('Document has no Calc program.'); return finish(); }
    try {
      const session = createSession(program, SCENARIO_LIMITS);
      const defaults = session.allInputValues();
      const changes = new Map<string, InputValue>();
      // Sorting diagnostic field names makes JSON property reordering immaterial.
      for (const field of Object.keys(set).sort()) {
        if (!defaults.has(field) || field.includes('.')) { problem('Unknown whole input.', field); continue; }
        const value = set[field] as InputValue; // JSON null was recursively excluded; Calc checks the declared schema.
        if (checkInputValue(shape, field, value) !== undefined) {
          problem('Input has wrong type, shape or exceeds an input resource limit.', field);
          continue;
        }
        changes.set(field, value);
      }
      if (problems.length) return finish();
      // Domain refusal is independent of key order and against defaults. Aggregate
      // capacity is not attributable to any one field, even for rejection scenarios.
      let total = 0;
      for (const [field, value] of defaults) total += inputMembers(changes.get(field) ?? value);
      if (total > MAX_ARRAY_INPUT_TOTAL) { problem('Combined input capacity limit exceeded; not an individual domain rejection.'); return finish(); }
      const rejected = new Set(rejects);
      for (const [field, value] of changes) {
        const refused = checkInputValue(program, field, value) !== undefined;
        if (refused !== rejected.has(field)) problem(refused ? 'Unexpected input domain rejection.' : 'Expected input domain rejection did not occur.', field);
      }
      if (!rejects && !problems.length) {
        if (session.setMany(changes) !== undefined) { problem('Atomic input transaction rejected.'); return finish(); }
        for (const field of Object.keys(expect!).sort()) {
          if (!program.names.has(field) || program.names.get(field)?.kind === 'function') { problem('Unknown or unreadable Calc name.', field); continue; }
          const issue = matchResult(session, field, expect![field]!, tolerance, budget);
          if (issue) problem(issue, field);
        }
      }
      if (pageStepsUsed() >= 1) problem('Calc command work limit exceeded.');
    } catch { problem('Cannot evaluate scenario.'); }
    return finish();
  });
}
