import type { Diagnostic, Span } from './types.js';

/** A number that can be missing where one is needed. `through`: the functions between the call and the code with the problem, outermost first. */
export type Problem = { readonly span: Span; readonly text: string; readonly through: readonly string[] };

const placeOf = (s: Span): string => `${s.block}:${s.start}:${s.end}`;

/** The problems found in one piece of source: the first at each place, in the order they were found. */
export class Problems {
  private readonly found = new Map<string, Problem>();

  report(span: Span, text: string, through: readonly string[] = []): void {
    const place = placeOf(span);
    if (!this.found.has(place)) this.found.set(place, { span, text, through });
  }
  /** Where there are problems. */
  places(): ReadonlySet<string> { return new Set(this.found.keys()); }
  /** The first problem that is at none of these places. */
  firstOutside(places: ReadonlySet<string>): Problem | undefined {
    for (const [place, problem] of this.found) if (!places.has(place)) return problem;
    return undefined;
  }
  diagnostics(): Diagnostic[] {
    return [...this.found.values()].map(p => ({ severity: 'error', span: p.span, message: messageOf(p) }));
  }
}

function messageOf({ text, through }: Problem): string {
  if (!through.length) return text;
  return `in ${through[0]}(…)${through.length > 1 ? `, through ${through[through.length - 1]}(…)` : ''}: ${text}`;
}
