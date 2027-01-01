import { DEFAULT_LIMITS, type Limits } from './types.js';

/** The steps of one page's work (#661), shared by the budgets made during it. */
export class PageSteps {
  private used = 0;
  constructor(readonly max: number) {}
  take(steps: number): void { this.used += steps; }
  /** Whether more steps are taken than the page has, or would be with `more`. */
  spent(more = 0): boolean { return this.used + more > this.max; }
  left(): number { return this.max - this.used; }
  /** The part that is taken: 1 or more when the steps are used up. */
  share(): number { return this.used / this.max; }
}

let current: PageSteps | undefined;

/** The page whose work is under way, if any: a budget made now counts for it. */
export const currentPage = (): PageSteps | undefined => current;

/**
 * Runs `run`, one render or one update of a page, with a step limit for all the calc work in it together (#661).
 * Each expression keeps its own `maxSteps`; once the page has taken `maxPageSteps`, every further expression is an
 * error. `run` must be synchronous. Called during another page's work, it is part of that work.
 */
export function withinPage<T>(limits: Limits | undefined, run: () => T): T {
  if (current) return run();
  const { maxSteps, maxPageSteps } = limits ?? DEFAULT_LIMITS;
  current = new PageSteps(maxPageSteps ?? 10 * Math.max(maxSteps, DEFAULT_LIMITS.maxSteps));
  try { return run(); } finally { current = undefined; }
}

/** The part of the page's steps that its work under way has used, for a host about to start more of it: 1 or more when they are used up, 0 outside `withinPage`. */
export function pageStepsUsed(): number { return current ? current.share() : 0; }
