import { MissingAnalysis } from './missing-analysis.js';
import type { Program } from './types.js';

/** Where a number can be missing (#547): which analysis answers for a program, and whether one is needed. */
export { MissingAnalysis } from './missing-analysis.js';
export { PRESENT } from './missing-values.js';

/** Whether source text can hold a `none`; a document and an expression without one have nothing to analyse. */
export const mentionsNone = (text: string): boolean => /\bnone\b/.test(text);

const analyses = new WeakMap<Program, MissingAnalysis>();
/** Keeps the analysis `parse` made for its program and for the program's unsimplified source. */
export function keepAnalysis(program: Program, analysis: MissingAnalysis): void {
  analyses.set(program, analysis);
  if (program.source) analyses.set(program.source, analysis);
}
/** The analysis of a program's names; made again, in document order, for a program a host has copied. */
function analysisOf(program: Program): MissingAnalysis {
  let a = analyses.get(program);
  if (a) return a;
  a = new MissingAnalysis(program.modules);
  if (program.optional) {
    const definitions = new Map((program.source ?? program).definitions.map(d => [d.name, d]));
    for (const [name, info] of program.names) {
      if (program.broken.has(name)) continue;
      const fn = info.kind === 'function' ? program.functions?.get(name) : undefined;
      const array = info.kind === 'array' ? program.arrays?.get(name) : undefined;
      const value = definitions.get(name);
      if (fn) a.defineFunction(fn);
      // An array input's expression only reads its own name.
      else if (array && !(array.kind === 'ref' && array.name === name)) a.define(name, array);
      else if (value?.kind === 'value') a.define(name, value.expr);
    }
  }
  keepAnalysis(program, a);
  return a;
}
/** The analysis to check a host's expressions with, or undefined when neither the document nor `texts` mention `none`. */
export function missingIn(program: Program, ...texts: readonly (string | undefined)[]): MissingAnalysis | undefined {
  return program.optional || texts.some(t => t !== undefined && mentionsNone(t)) ? analysisOf(program) : undefined;
}
