import type { ModuleWriter } from './module-writer.js';
import { denseLength, InvalidModule, ownValue, recordKeys } from './plain-data.js';
import { validText } from './record-input.js';
import { DEFAULT_LIMITS, MAX_HOST_ITEMS, type Limits } from './types.js';

/**
 * Writes the body of a module that a host gives as a record of values: a definition for each field, and its export.
 * All datasets share one count of items. Each part is written as soon as it is read, so a limit also ends the reading.
 */
export function createDatasetWriter(out: ModuleWriter, limits: Pick<Limits, 'maxDepth'>): (data: unknown) => void {
  let items = 0;
  const fieldNames = (record: object): string[] => recordKeys(record).map(key => out.checkName(key));

  const writeValue = (v: unknown, depth: number): void => {
    if (++items > MAX_HOST_ITEMS || depth > Math.min(limits.maxDepth, DEFAULT_LIMITS.maxDepth))
      throw new InvalidModule('dataset exceeds the item or nesting limit');
    if (typeof v === 'number' && Number.isFinite(v)) return out.write(String(v));
    if (validText(v)) return out.write(JSON.stringify(v));
    if (!v || typeof v !== 'object') throw new InvalidModule('expected finite numbers, valid text, arrays or records');
    return Array.isArray(v) ? writeArray(v, depth) : writeRecord(v, depth);
  };

  const writeArray = (array: readonly unknown[], depth: number): void => {
    const length = denseLength(array);
    out.write('[');
    for (let i = 0; i < length; i++) {
      if (i) out.write(',');
      writeValue(ownValue(array, i), depth + 1);
    }
    out.write(']');
  };

  const writeRecord = (record: object, depth: number): void => {
    out.write('{');
    for (const [i, name] of fieldNames(record).entries()) {
      out.write((i ? ',' : '') + name + ':');
      writeValue(ownValue(record, name), depth + 1);
    }
    out.write('}');
  };

  return data => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new InvalidModule('expected a dataset record');
    const names = fieldNames(data);
    for (const name of names) {
      out.write(name + '=');
      writeValue(ownValue(data, name), 1);
      out.write('\n');
    }
    out.write(`export {${names.join(',')}}`);
  };
}
