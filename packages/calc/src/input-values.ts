/** Checks the values that a host gives to inputs. Nothing here evaluates an expression. */
import { checkConstraint, formatDomain } from './input-constraints.js';
import { checkedValue, inputMembers, sameInput, validText } from './record-input.js';
import { MAX_ARRAY_INPUT_LENGTH, MAX_ARRAY_INPUT_TOTAL, type ArrayInput, type InputArray, type InputRecord, type InputValue, type Program, type RecordInput } from './types.js';

/** Check a reader-supplied value for an input. Returns an error message, or undefined if it's acceptable. */
export function checkInputValue(program: Program, name: string, value: InputValue): string | undefined {
  const structured = program.arrayInputs?.find(d => d.name === name) ?? program.recordInputs?.find(d => d.name === name);
  if (structured) {
    const v = canonicalStructuredInput(structured, value);
    return typeof v === 'string' ? v : undefined;
  }
  const text = program.textInputs?.find(d => d.name === name);
  if (text) {
    if (!validText(value)) return `"${name}" takes a valid string of up to 4096 UTF-8 bytes`;
    if (text.choices && !text.choices.includes(value)) return `"${name}" is outside its string domain`;
    return text.constraint && checkConstraint(name, value, text.constraint);
  }
  const def = program.inputs.find(d => d.name === name);
  if (!def) return `"${name}" is not an input`;
  if (typeof value !== 'number') return `"${name}" takes a number, not ${(value as unknown) === null ? 'a missing one' : typeof value === 'string' ? 'a string' : Array.isArray(value) ? 'an array' : 'a record'}`;
  if (!Number.isFinite(value)) return 'enter a number';
  // A finite domain (#566) admits only its listed values; its range is just their hull.
  if (def.domain) return def.domain.includes(value) ? undefined : `choose one of ${formatDomain(def.domain)}`;
  if (def.range && (value < def.range.min || value > def.range.max)) return `enter a number from ${def.range.min} to ${def.range.max}`;
  return undefined;
}

/**
 * @internal The canonical value of an array input (#86) for an untrusted host value: a new frozen array
 * in supplied order unless a host binding says otherwise, with -0 as 0, or why it is rejected. Only `Array.isArray`, `length`
 * and indexing are used, never the value's own methods, and the length is checked before any member is
 * read. A member that is not a finite number (a hole included), one outside the
 * range, or too many members rejects the whole value; nothing is silently dropped.
 */
function numericInputArray(input: ArrayInput, value: unknown): readonly number[] | string {
  const malformed = `"${input.name}" takes an array of numbers`;
  const out: number[] = [];
  // A Proxy passes Array.isArray and can throw from any read: that is a malformed value, never an exception.
  try {
    if (!Array.isArray(value)) return malformed;
    const length: unknown = value.length;
    if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0 || length > MAX_ARRAY_INPUT_LENGTH) return `choose at most ${MAX_ARRAY_INPUT_LENGTH} values`;
    for (let i = 0; i < length; i++) {
      const v: unknown = value[i];
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'each value must be a finite number';
      out.push(v === 0 ? 0 : v);
    }
  } catch {
    return malformed;
  }
  const problem = input.normalize?.(out);
  if (problem) return problem.message;
  const range = input.range;
  if (input.domain) { for (const v of out) if (!input.domain.includes(v)) return `choose values from ${formatDomain(input.domain)}`; }
  else if (range) for (const v of out) if (v < range.min || v > range.max) return `choose values from ${range.min} to ${range.max}`;
  return Object.freeze(out);
}

// Use one validator for controller events, whole-record actions, direct writes and snapshots.
export function canonicalStructuredInput(input: ArrayInput | RecordInput, value: unknown): InputArray | InputRecord | string {
  const type = 'shape' in input ? input.shape : input.type ?? 'array';
  const v = !('shape' in input) && type === 'array'
    ? numericInputArray(input, value) : checkedValue(input.name, type, value);
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return `"${input.name}" takes an array or record`;
  if (!('shape' in input) && input.choices && (v as readonly string[]).some(item => !input.choices!.includes(item)))
    return `"${input.name}" includes a value outside its string domain`;
  if ('shape' in input && input.choices && !input.choices.some(choice => sameInput(choice, v)))
    return `"${input.name}" is outside its record domain`;
  const error = input.constraint && checkConstraint(input.name, v, input.constraint);
  if (error) return error;
  if (!('shape' in input) && type === 'strings' && input.normalize?.strings) {
    const items = [...v as readonly string[]];
    return input.normalize.strings(items)?.message ?? Object.freeze(items);
  }
  return v;
}

/**
 * Restore entries independently, retaining defaults for malformed values. When the final
 * snapshot exceeds the document cap, drop growing entries from the end. Preserve space
 * released by shrinking entries even if they appear after the entries that grow.
 */
export function canonicalStructuredInputs(program: Program, values: ReadonlyMap<string, unknown>,
  accept: (name: string, value: InputArray | InputRecord) => boolean = () => true): Map<string, InputArray | InputRecord> {
  const inputs = [...program.arrayInputs ?? [], ...program.recordInputs ?? []];
  const accepted = new Map<string, InputArray | InputRecord>();
  let total = inputs.reduce((n, input) => n + inputMembers(input.default), 0);
  let growth = 0;
  const increases: [string, number][] = [];
  for (const input of inputs) {
    if (!values.has(input.name)) continue;
    const v = canonicalStructuredInput(input, values.get(input.name));
    if (typeof v === 'string' || !accept(input.name, v)) continue;
    const delta = inputMembers(v) - inputMembers(input.default);
    if (delta > 0) {
      // Even if all remaining defaults shrink to zero, this prefix cannot fit.
      if ((growth += delta) > MAX_ARRAY_INPUT_TOTAL) continue;
      increases.push([input.name, delta]);
    }
    total += delta;
    accepted.set(input.name, v);
  }
  while (total > MAX_ARRAY_INPUT_TOTAL && increases.length) {
    const [name, delta] = increases.pop()!;
    accepted.delete(name);
    total -= delta;
  }
  return accepted;
}

/** Compatibility helper for hosts that only restore flat numeric arrays. */
export function canonicalArrayInputs(program: Program, values: ReadonlyMap<string, unknown>,
  accept: (name: string, value: readonly number[]) => boolean = () => true): Map<string, readonly number[]> {
  const numeric = new Set(program.arrayInputs?.filter(i => !i.type || i.type === 'array').map(i => i.name));
  return canonicalStructuredInputs(program, values, (name, v) =>
    numeric.has(name) && accept(name, v as readonly number[])) as Map<string, readonly number[]>;
}
