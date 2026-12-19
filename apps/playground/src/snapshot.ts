import type { InputValue } from '@vchernoy/calc';

// #559. Numeric fields stay in the legacy object for older readers. A separate
// envelope carries structured values so old readers can still restore numbers.
export const MAX_SNAPSHOT_BYTES = 500_000;
const MAX_DEPTH = 200;
const MAX_NODES = 100_000;

type WireValue = number | { t: 'str'; value: string } | WireValue[] | { t: 'rec'; fields: Record<string, WireValue> };
type Envelope = { v: 2; values: [string, WireValue][] };

// Input is either an accepted Calc snapshot or bounded JSON. Host schemas and
// selection domains are checked by mount, after the data format is validated.
function visitor(encode: boolean) {
  let remaining = MAX_NODES;
  function visit(value: unknown, depth = 0): unknown {
    if (depth > MAX_DEPTH || --remaining < 0) throw new RangeError('Snapshot limit exceeded');
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (encode && typeof value === 'string') return { t: 'str', value };
    if (!encode && value && typeof value === 'object' && 't' in value && value.t === 'str' &&
        'value' in value && typeof value.value === 'string') return value.value;
    if (!value || typeof value !== 'object') throw new TypeError('Invalid value');
    if (Array.isArray(value)) return value.map(item => visit(item, depth + 1));
    const fields = encode ? value : ('t' in value && value.t === 'rec' && 'fields' in value ? value.fields : undefined);
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new TypeError('Unknown record');
    const mapped = Object.fromEntries(Object.entries(fields).map(([name, child]) => [name, visit(child, depth + 1)]));
    return encode ? { t: 'rec', fields: mapped } : mapped;
  }
  return visit;
}

export function snapshot(inputs: ReadonlyMap<string, InputValue>): { inputs: Record<string, number>; state?: Envelope } {
  const numbers: [string, number][] = [];
  const values: Envelope['values'] = [];
  const encode = visitor(true);
  for (const [name, value] of inputs) {
    if (typeof value === 'number') {
      if (Number.isFinite(value)) numbers.push([name, value]);
    } else values.push([name, encode(value) as WireValue]);
  }
  return { inputs: Object.fromEntries(numbers), ...(values.length ? { state: { v: 2, values } } : {}) };
}

export type Restored = { inputs: Map<string, InputValue>; skipped: string[] };

/** Reject malformed envelopes. Skip incompatible entries independently, including future tags. */
export function readSnapshot(state: unknown, limit: number): Restored | undefined {
  if (!state || typeof state !== 'object' || !('v' in state) || state.v !== 2 ||
      !('values' in state) || !Array.isArray(state.values) || state.values.length > limit) return undefined;
  const inputs = new Map<string, InputValue>();
  const skipped: string[] = [];
  const seen = new Set<string>();
  const decode = visitor(false);
  for (const pair of state.values) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || seen.has(pair[0])) return undefined;
    seen.add(pair[0]);
    try { inputs.set(pair[0], decode(pair[1]) as InputValue); }
    catch (error) {
      if (error instanceof RangeError) return undefined;
      skipped.push(pair[0]);
    }
  }
  return { inputs, skipped };
}
