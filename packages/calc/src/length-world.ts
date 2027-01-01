import type { InputConstraint } from './input-constraints.js';
import type { Expr, Program, Range, Shape } from './types.js';

/** An array input (#86): the range of its members, or all its declaration says of them and of its length. */
export type ArrayInputDeclaration = { range?: Range; constraint?: InputConstraint };

/** What the length analysis knows about document names. */
export type World = {
  /** A numeric input, with its declared range. */
  input(name: string): { range?: Range; text?: true } | undefined;
  /** A scalar value name: its (simplified) expression, or its proven constant. */
  value(name: string): Expr | number | string | undefined;
  /** A document array's expression; array inputs are `arrayInput`. */
  array(name: string): Expr | undefined;
  arrayInput(name: string): ArrayInputDeclaration | undefined;
};

/** Writable arrays and array leaves of record inputs, shared by length analysis and folding. */
export function arrayInputDeclarations(program: Program): Map<string, ArrayInputDeclaration> {
  const arrayInputs = new Map<string, ArrayInputDeclaration>((program.arrayInputs ?? []).map(i => [i.name, i]));
  // Array leaves of input records have no separate writable declaration.
  function recordArrays(root: string, shape: Shape, schema?: InputConstraint): void {
    for (const [key, field] of shape) {
      const name = root + '.' + key;
      const c = schema?.kind === 'record' ? schema.fields.get(key) : undefined;
      if (field instanceof Map) recordArrays(name, field, c);
      else if (field !== 'number' && field !== 'string') arrayInputs.set(name, c ? { constraint: c } : {});
    }
  }
  for (const r of program.recordInputs ?? []) recordArrays(r.name, r.shape, r.constraint);
  return arrayInputs;
}

/** The analysis's view of a parsed (and simplified) program. */
export function programWorld(program: Program): World {
  const defs = new Map(program.definitions.map(d => [d.name, d]));
  const arrayInputs = arrayInputDeclarations(program);
  return {
    input: name => { const d = defs.get(name); return d?.kind === 'input' ? d.text ? { text: true } : (d.range ? { range: d.range } : {}) : undefined; },
    value: name => { const d = defs.get(name); return d?.kind === 'value' ? (d.expr.kind === 'num' ? d.expr.value : d.expr) : undefined; },
    array: name => (arrayInputs.has(name) ? undefined : program.arrays?.get(name)),
    arrayInput: name => arrayInputs.get(name),
  };
}
