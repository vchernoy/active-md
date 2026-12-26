import { MAX_HOST_ITEMS, MAX_STRING_RESULT_BYTES, utf8Bytes } from '@vchernoy/calc';

export type Json = null | number | string | Json[] | JsonMap;
export type JsonMap = { [name: string]: Json };
export const map = (v: Json | undefined): v is JsonMap => !!v && typeof v === 'object' && !Array.isArray(v);
export const own = (v: JsonMap, name: string) => Object.prototype.hasOwnProperty.call(v, name);
export const MAX_DEPTH = 32;
export class SchemaError extends Error {}
export const invalid = (message: string): never => { throw new SchemaError(message); };

/** Strict JSON with bounded depth/work and duplicate decoded keys rejected at every level.
 * Use JSON.parse only for individual strings, never for objects that could conceal duplicate keys. */
export function parseJson(source: string, kind: 'Scenario' | 'Module' = 'Scenario'): Json {
  const lower = kind.toLowerCase();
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
  const require = (c: string) => { if (!accept(c)) invalid(`Malformed ${lower} JSON.`); };
  const readString = (): string => {
    const token = take(string);
    if (token === undefined) return invalid(`Malformed ${lower} JSON string.`);
    const value: string = JSON.parse(token);
    if (/[\uD800-\uDFFF]/u.test(value) || utf8Bytes(value) > MAX_STRING_RESULT_BYTES)
      return invalid(`${kind} JSON string is invalid or too large.`);
    return value;
  };
  const read = (depth: number): Json => {
    if (depth > MAX_DEPTH || ++nodes > MAX_HOST_ITEMS) return invalid(`${kind} JSON exceeds the nesting or item limit.`);
    ws();
    if (accept('{')) {
      const out: JsonMap = Object.create(null);
      if (accept('}')) return out;
      do {
        ws();
        if (++nodes > MAX_HOST_ITEMS) return invalid(`${kind} JSON exceeds the item limit.`);
        const key = readString();
        if (own(out, key)) return invalid(`Duplicate ${lower} JSON key.`);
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
    return invalid(`${kind} JSON needs finite numbers, strings, arrays, records or null; booleans are not supported.`);
  };
  const value = read(0);
  ws();
  if (i !== source.length) return invalid(`Malformed ${lower} JSON.`);
  return value;
}
