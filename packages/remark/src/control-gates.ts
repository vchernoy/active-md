import type { Program } from '@vchernoy/calc';
import type { VFile } from 'vfile';
import type { Conditions } from './conditions.js';
import { controlName, isRenderedControl } from './control-nodes.js';
import type { Directive, ReportFn, Session, ShowErrorFn } from './directive-context.js';
import type { DocumentIndex } from './document-index.js';
import { at } from './document-report.js';
import { checkWhenControls, type WhenCheck } from './when-check.js';

export type ControlGatesContext = {
  file: VFile;
  program: Program;
  session: Session;
  maxSteps: number | undefined;
  index: Pick<DocumentIndex, 'whens' | 'controls' | 'enclosing'>;
  conditions: Pick<Conditions, 'expressionOf'>;
  disabledCheck: (node: Directive) => WhenCheck | undefined;
  showError: ShowErrorFn;
  report: ReportFn;
};

/**
 * Reports a reader's possible dead ends, after the walk: a :::when or a disabled= that depends on an input whose every
 * control it can hide or lock. A :::when is reported in place; a control that can lock itself becomes an error note.
 */
export function checkControlGates({ file, program, session, maxSteps, index, conditions, disabledCheck, showError, report }: ControlGatesContext): void {
  // The analysis names a gate by its position: first every :::when, then every disabled=.
  const gates: Directive[] = [...index.whens];
  const checks: WhenCheck[] = index.whens.map(node => {
    const expression = conditions.expressionOf(node) ?? '';
    return { expression, deps: session.compile(expression, 'when-check').deps };
  });
  const whenIndexes = new Map(index.whens.map((node, i) => [node, i]));
  const controls = index.controls.filter(isRenderedControl).map(node => {
    const around = index.enclosing(node).map(block => whenIndexes.get(block)!);
    const disabled = disabledCheck(node);
    if (disabled) {
      around.push(checks.length);
      checks.push(disabled);
      gates.push(node);
    }
    return { name: controlName(node, file), ancestors: around };
  });
  for (const problem of checkWhenControls(program, checks, controls, maxSteps)) {
    const node = gates[problem.index]!;
    if (problem.severity === 'error' && disabledCheck(node)) showError(node, problem.message);
    else report(problem, at(node));
  }
}
