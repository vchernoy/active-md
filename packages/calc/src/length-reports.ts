import { ownName } from './internal-names.js';
import type { Place } from './length-scope.js';
import type { Diagnostic, Span } from './types.js';

/** The problems that one length analysis has found, each reported once. */
export class LengthReports {
  readonly diagnostics: Diagnostic[] = [];
  private readonly reported = new Map<string, Diagnostic>();
  /** Positions with a problem found without call context: the same problem in a call is not repeated. */
  private readonly plain = new Map<string, Diagnostic>();

  /** Reports what the check `check` found at `span`, or at the outermost call that causes it. */
  add(check: 'index' | 'empty', severity: 'error' | 'warning', message: string, span: Span, { site, owner }: Place): void {
    const position = `${check}:${span.block}:${span.start}:${span.end}`;
    // Found again, now where it runs for every input: the diagnostic there is becomes an error.
    const again = (found: Diagnostic): void => { if (severity === 'error') found.severity = 'error'; };
    if (site) {
      const found = this.plain.get(position);
      if (found) return again(found);
      span = site.span;
    }
    // Two calls inside that one can write the same function differently: `i.at` in the document, `at` in its module.
    const key = `${span.block}:${span.start}:${span.end}:${site ? ownName(site.fn) : ''}:${message}`;
    const found = this.reported.get(key);
    if (found) return again(found);
    const diagnostic: Diagnostic = { severity, message: site ? `in ${site.callee}(…): ${message}` : message, span, ...(owner ? { name: owner } : {}) };
    this.reported.set(key, diagnostic);
    if (!site) this.plain.set(position, diagnostic);
    this.diagnostics.push(diagnostic);
  }
}
