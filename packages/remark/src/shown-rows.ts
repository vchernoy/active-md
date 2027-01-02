import { ROW, type CompiledRows, type Program, type RowsResult, type ScalarResult } from '@vchernoy/calc';
import type { ContainerDirective } from 'mdast-util-directive';
import type { BlockErrors, ConstantControlValueFn, DirectiveBaseContext, Session } from './directive-context.js';
import type { Generator } from './generated-rows.js';
import { endProblem, lengthProblem } from './generator-problems.js';

/** Makes the rows that generated blocks show at render, and tells the author what stopped or cut them. Nothing in a hidden branch is evaluated. */
export function createShownRows({ program, isVisible, report, at }: DirectiveBaseContext & { program: Pick<Program, 'names'> }) {
  return {
    /** A document name `row` is hidden inside a generator, where row is the current row: says so once per block. */
    warnRowShadow(node: ContainerDirective, what: string): void {
      if (program.names.has(ROW) && isVisible(node)) report({ message: `the document defines "${ROW}", but inside this ${what}'s next, until and values ${ROW} is the current row (from still reads the document's ${ROW}); rename the document's ${ROW} to use it there`, severity: 'warning' }, at(node));
    },

    /** The rows that a generated block shows now, undefined in a hidden one. `name`: how messages call the block. */
    showRows<T extends ScalarResult>(node: ContainerDirective, name: string, rows: CompiledRows<T>, gen: Generator): RowsResult<T> | undefined {
      if (!isVisible(node)) return undefined;
      const result = rows.evaluate(gen.limit, gen.every);
      for (const problem of [endProblem(result.end, gen), lengthProblem(rows.rowsLength(), gen)]) {
        if (problem) report({ ...problem, message: `${name}: ${problem.message}` }, at(node));
      }
      return result;
    },
  };
}

/** Shared helpers for row-generating directives (`:::table`, `:::line`, generated `:::bars`) (#775). */
export type RowsDirectiveContext = DirectiveBaseContext & BlockErrors & ReturnType<typeof createShownRows> & {
  locale: string | undefined;
  session: Session;
  /** The value of an option that must be constant, as limit= must. */
  constantControlValue: ConstantControlValueFn;
};
