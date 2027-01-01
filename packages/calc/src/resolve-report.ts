import { unresolved, type Resolved } from './resolved.js';
import type { Diagnostic, Span } from './types.js';

/** A moment in a report, to compare with or go back to. */
export type Mark = { readonly problems: number; readonly warnings: number };

/** What resolving one expression reports, in the order it is found. */
export type Report = {
  /** The errors so far: also for the checks that add to a list they are given. */
  readonly problems: Diagnostic[];
  readonly warnings: Diagnostic[];
  error(span: Span, message: string): void;
  warn(span: Span, message: string): void;
  /** Report an error that leaves the expression at `whole` without a type: what stands in for it, so that its readers say nothing more. */
  fail(span: Span, message: string, whole: Span): Resolved;
  mark(): Mark;
  /** Whether there are errors after `mark`. */
  failedSince(mark: Mark): boolean;
  /** Forget what was reported after `mark`. */
  rewind(mark: Mark): void;
};

export function createReport(): Report {
  const problems: Diagnostic[] = [];
  const warnings: Diagnostic[] = [];
  const error = (span: Span, message: string): void => { problems.push({ severity: 'error', span, message }); };
  return {
    problems, warnings, error,
    warn: (span, message) => { warnings.push({ severity: 'warning', span, message }); },
    fail: (span, message, whole) => {
      error(span, message);
      return unresolved(whole);
    },
    mark: () => ({ problems: problems.length, warnings: warnings.length }),
    failedSince: mark => problems.length > mark.problems,
    rewind: mark => {
      problems.length = mark.problems;
      warnings.length = mark.warnings;
    },
  };
}
