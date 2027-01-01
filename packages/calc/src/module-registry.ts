import { MAX_ARRAY_LENGTH } from './builtins.js';
import { tokenize } from './lexer.js';
import { parse } from './parser.js';
import { validText } from './record-input.js';
import { MAX_FIELDS } from './record-limits.js';
import { DEFAULT_LIMITS, MAX_HOST_ITEMS, type Diagnostic, type Limits } from './types.js';

/** Ordered, host-selected snapshots. Source is a module body, including its export list. */
export type ModuleEntry =
  | { name: string; kind: 'calc'; source: string }
  | { name: string; kind: 'value'; value: unknown };

export type PreparedModules =
  | { ok: true; blocks: readonly { readonly id: string; readonly text: string }[]; diagnostics: readonly Diagnostic[] }
  | { ok: false; diagnostics: readonly Diagnostic[] };

class InvalidModule extends Error {}

/** Read plain JSON without invoking getters or toJSON. */
function own(obj: object, key: string | number): unknown {
  const d = Object.getOwnPropertyDescriptor(obj, key);
  if (!d?.enumerable || !('value' in d)) throw new InvalidModule('expected an own data property');
  return d.value;
}

/**
 * Build isolated local modules for parse([...prepared.blocks, ...document], limits).
 * The host decides what to expose. No paths, resolvers or document-controlled I/O.
 */
export function prepareModules(entries: readonly ModuleEntry[], limits: Limits = DEFAULT_LIMITS): PreparedModules {
  const blocks: { id: string; text: string }[] = [];
  let id = 'modules', remaining = limits.maxSourceLength, nodes = 0;
  const checkName = (key: unknown): string => {
    if (typeof key === 'string' && key.length <= remaining) {
      const first = tokenize(id, key)[0]!;
      if (first.t === 'name' && first.value === key) return key;
    }
    throw new InvalidModule('expected a Calc identifier within the source limit');
  };
  const fields = (obj: object): string[] => {
    const proto = Object.getPrototypeOf(obj);
    if (proto !== null && proto !== Object.prototype) throw new InvalidModule('expected a plain record');
    const keys = Reflect.ownKeys(obj);
    if (!keys.length || keys.length > MAX_FIELDS) throw new InvalidModule(`expected 1 to ${MAX_FIELDS} record fields`);
    return keys.map(checkName);
  };
  let text = '';
  const write = (s: string): void => {
    if ((remaining -= s.length) < 0) throw new InvalidModule('modules exceed the Calc source limit');
    text += s;
  };
  const literal = (v: unknown, depth: number): void => {
    if (++nodes > MAX_HOST_ITEMS || depth > Math.min(limits.maxDepth, DEFAULT_LIMITS.maxDepth))
      throw new InvalidModule('dataset exceeds the item or nesting limit');
    if (typeof v === 'number' && Number.isFinite(v)) return write(String(v));
    if (validText(v)) return write(JSON.stringify(v));
    if (!v || typeof v !== 'object') throw new InvalidModule('expected finite numbers, valid text, arrays or records');
    if (Array.isArray(v)) {
      const length = v.length;
      if (!length || length > MAX_ARRAY_LENGTH || Reflect.ownKeys(v).length !== length + 1)
        throw new InvalidModule(`expected a dense array with 1 to ${MAX_ARRAY_LENGTH} elements`);
      write('[');
      for (let i = 0; i < length; i++) {
        if (i) write(',');
        literal(own(v, i), depth + 1);
      }
      return write(']');
    }
    write('{');
    for (const [i, key] of fields(v).entries()) {
      write((i ? ',' : '') + key + ':');
      literal(own(v, key), depth + 1);
    }
    write('}');
  };

  try {
    if (!Array.isArray(entries) || entries.length > limits.maxDefinitions)
      throw new InvalidModule('expected a module list within the definition limit');
    for (let i = 0; i < entries.length; i++) {
      id = `module:#${i + 1}`;
      const entry = own(entries, i);
      if (!entry || typeof entry !== 'object') throw new InvalidModule('expected a module entry');
      const name = checkName(own(entry, 'name'));
      id = `module:${name}`;
      text = '';
      write(`module ${name} {\n`);
      const kind = own(entry, 'kind');
      if (kind === 'calc') {
        const source = own(entry, 'source');
        if (typeof source !== 'string') throw new InvalidModule('expected Calc source');
        write(source);
        // Only actual brace tokens affect scope. A body must never close its own wrapper.
        let depth = 0;
        for (const t of tokenize(id, source)) {
          if (t.t !== 'op') continue;
          if (t.value === '{') depth++;
          if (t.value === '}' && --depth < 0) throw new InvalidModule('unexpected module closing brace');
        }
      } else if (kind === 'value') {
        const data = own(entry, 'value');
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new InvalidModule('expected a dataset record');
        const keys = fields(data);
        for (const key of keys) {
          write(key + '=');
          literal(own(data, key), 1);
          write('\n');
        }
        write(`export {${keys.join(',')}}`);
      } else throw new InvalidModule('expected a calc or value module');
      write('\n}');
      blocks.push(Object.freeze({ id, text }));
    }
  } catch (error) {
    const message = error instanceof InvalidModule ? error.message : 'invalid module snapshot';
    return { ok: false, diagnostics: [{ severity: 'error', message, span: { block: id, start: 0, end: 0, line: 1, column: 1 } }] };
  }
  // Share the parser's rules for names, shapes, dependencies, definitions and budgets.
  const { diagnostics } = parse(blocks, limits);
  return diagnostics.some(d => d.severity === 'error')
    ? { ok: false, diagnostics }
    : { ok: true, blocks: Object.freeze(blocks), diagnostics };
}
