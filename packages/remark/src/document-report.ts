import { pageStepsUsed, type Diagnostic } from '@vchernoy/calc';
import type { VFile } from 'vfile';
import type { AtFn, NodePosition, Place, ReportFn } from './directive-context.js';
import { STRING_OUTPUT_LIMIT } from './string-output.js';

/** Where a message about a node points: the start of the node. */
export const at: AtFn = node => (node.position ? { line: node.position.start.line, column: node.position.start.column } : undefined);

/** Adds the problems of one document to its file as messages, with the severity as the rule ID. */
export function createReporter(file: VFile): ReportFn {
  let textLimitReported = false;
  return (d, place) => {
    // Every value after the limit on text has this problem, so the first one speaks for all.
    if (d.message.endsWith(STRING_OUTPUT_LIMIT)) {
      if (textLimitReported) return;
      textLimitReported = true;
    }
    const m = file.message(d.message, place ? { place } : undefined);
    m.source = 'active-md';
    // The page's step limit (#661) stops a display, not the document: a quiz on the same page still works.
    m.ruleId = pageStepsUsed() >= 1 && d.message.includes('the page took too many steps (limit ') ? 'warning' : d.severity;
  };
}

/**
 * A reporter for rendering one directive after another. A plugin can add a part without a position, such as a line of a
 * chart or an option of a control: a message about it is at the directive that holds it (#877). The part itself gets no
 * position, since it isn't in the document.
 */
export function createDirectiveReporter(report: ReportFn) {
  let holder: Place;
  return {
    report: ((d, place) => report(d, place ?? holder)) satisfies ReportFn,
    /** Renders a directive. Nothing after it can fall back to its position. */
    within<T>(directive: NodePosition, render: () => T): T {
      const outer = holder;
      holder = at(directive) ?? outer;
      try {
        return render();
      } finally {
        holder = outer;
      }
    },
  };
}

export type CalcReportContext = {
  report: ReportFn;
  /** The host's module in a block, by the block's ID. */
  modules: ReadonlyMap<string, string>;
  placeOf: (span: Diagnostic['span']) => Place;
};

/** Reports a diagnostic of a Calc block. Text of a module isn't in the document, so its message names the module and line. */
export function createCalcReporter({ report, modules, placeOf }: CalcReportContext): (d: Diagnostic) => void {
  return d => {
    const module = modules.get(d.span.block);
    if (module === undefined) report(d, placeOf(d.span));
    else report({ ...d, message: `module:${module}:${d.span.line}:${d.span.column}: ${d.message}` }, undefined);
  };
}
