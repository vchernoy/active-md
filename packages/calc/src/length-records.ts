import type { Rule } from './length-rule.js';
import { deeper } from './length-scope.js';
import { picked, type Lazy } from './length-values.js';

/** Records in the length analysis: their fields are analysed when they are read. */

export const analyseRecord: Rule<'record'> = (e, at, { nesting, work }) => {
  const inside = deeper(at), fields = new Map<string, Lazy>();
  work.lazies(e.fields.length);
  for (const f of e.fields) fields.set(f.name, nesting.lazy(f.expr, inside));
  return { k: 'rec', fields, safe: true };
};

export const analyseField: Rule<'field'> = (e, at, { value, work }) => {
  const of = value(e.of, deeper(at));
  if (of?.k !== 'rec') return undefined;
  const field = of.fields.get(e.name)?.force(at.guards);
  return field && { ...(of.picked ? picked(field, work) : field), safe: of.safe && field.safe };
};

export const analyseWith: Rule<'with'> = (e, at, { value, work }) => {
  const inside = deeper(at);
  const left = value(e.base, inside), rec = value(e.rec, inside);
  if (rec?.k !== 'rec') return undefined;
  const base = left?.k === 'rec' ? left : undefined;
  work.entries(base?.fields.size ?? 0);
  const fields = new Map(base?.fields);
  for (const [name, field] of rec.fields) fields.set(name, field);
  return { k: 'rec', fields, safe: !!base?.safe && rec.safe, ...(rec.picked || base?.picked ? { picked: true } : {}) };
};
