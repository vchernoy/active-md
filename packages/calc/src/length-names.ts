import type { Rule } from './length-rule.js';
import { deeper, Env, narrowedName } from './length-scope.js';

/** What a name stands for in the length analysis: a local, a name narrowed by a test of its length, or a document name. */

export const analyseRef: Rule<'ref'> = (e, at, { documents, work }) => {
  const inScope = at.env.get(e.name, work) ?? at.env.get(narrowedName(e.name), work);
  return inScope ? inScope.force(at.guards) : documents.read(e.name);
};

export const analyseArrayRef: Rule<'arrayRef'> = (e, at, { documents, work }) => {
  const narrowed = at.env.get(narrowedName(e.name), work), { expr } = e.cell;
  if (narrowed) return narrowed.force(at.guards);
  if (documents.hasArray(e.name) || (expr?.kind === 'ref' && expr.name === e.name)) return documents.read(e.name);
  return expr && documents.referred(e.name, expr);
};

/** The locals last as long as this analysis of the block: a chain of them is analysed from here. */
export const analyseBlock: Rule<'block'> = (e, at, { value, nesting, work }) => {
  const inside = deeper(at), home = nesting.home();
  const env = Env.block(e.defs, work, at.env, (def, before) => nesting.lazy(def.expr, { ...inside, env: before }, home));
  return nesting.from(home, () => value(e.result, { ...inside, env }));
};
