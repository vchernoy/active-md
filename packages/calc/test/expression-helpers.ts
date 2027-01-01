import { parse, type Expr, type Program } from '../src/index.js';

/** The expressions of a program as its author wrote them, by name, before anything in them is simplified. */
export function written(text: string): { program: Program; of(name: string): Expr } {
  const program = parse([{ id: 'b', text }]);
  const errors = program.diagnostics.filter(d => d.severity === 'error');
  if (errors.length) throw new Error(errors.map(d => d.message).join('\n'));
  return {
    program,
    of(name) {
      const def = program.source!.definitions.find(d => d.name === name);
      if (def?.kind === 'value') return def.expr;
      const array = program.arrays?.get(name);
      if (!array) throw new Error(`no value ${name}`);
      return array;
    },
  };
}
