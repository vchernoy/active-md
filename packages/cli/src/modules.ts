import type { ModuleEntry } from '@vchernoy/calc';
import { map, own, parseJson, SchemaError } from './bounded-json.js';

const MAX_MODULES = 64;

/** A bounded, self-contained, host-selected snapshot. No entry can name a file or URL to load. */
export function parseModules(source: string): ModuleEntry[] | string {
  try {
    const root = parseJson(source, 'Module');
    if (!map(root) || Object.keys(root).length !== 2 || root.version !== 1 || !Array.isArray(root.modules)
      || !root.modules.length || root.modules.length > MAX_MODULES)
      return 'Module file needs version 1 and 1–64 modules.';
    const entries: ModuleEntry[] = [];
    const names = new Set<string>();
    for (const [index, item] of root.modules.entries()) {
      const bad = 'Module ' + (index + 1) + ': invalid or unknown schema fields.';
      if (!map(item) || Object.keys(item).length !== 3 || !own(item, 'name') || !own(item, 'kind')) return bad;
      const { name, kind } = item;
      if (typeof name !== 'string' || !name.trim() || name.length > 256 || names.has(name))
        return 'Module ' + (index + 1) + ': name must be nonempty, unique and at most 256 characters.';
      names.add(name);
      if (kind === 'calc' && own(item, 'source') && typeof item.source === 'string')
        entries.push({ name, kind, source: item.source });
      else if (kind === 'value' && own(item, 'value') && map(item.value))
        entries.push({ name, kind, value: item.value });
      else return bad;
    }
    return entries;
  } catch (error) {
    return error instanceof SchemaError ? error.message : 'Cannot parse module JSON.';
  }
}
