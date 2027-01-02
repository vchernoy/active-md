import { isStackOverflow } from './evaluation-error.js';

/** Steps for a whole document's definitions, and for one expression a host compiles. */
export const DOCUMENT_STEPS = 500_000;
export const EXPRESSION_STEPS = 100_000;

class Exhausted extends Error {}

/** The steps that the analysis of missing numbers may still take. Past the last one it stops where it is. */
export class Steps {
  constructor(private left: number) {}

  /** Counts work before it is done. Throws when there are too few steps left for it. */
  take(n = 1): void { if ((this.left -= n) < 0) throw new Exhausted(); }

  /** Runs `run` with `limit` steps of its own, which don't count here. */
  apart<T>(limit: number, run: () => T): T {
    const saved = this.left;
    this.left = limit;
    try { return run(); } finally { this.left = saved; }
  }
}

/** Whether `e` stopped an analysis that ran out of steps, or of JS stack. Anything else is a bug. */
export const ranOut = (e: unknown): boolean => e instanceof Exhausted || isStackOverflow(e);
