/** The most evaluations of `maxSteps` that one `batch` may take, however many inputs it sets. */
const MAX_BATCH_PASSES = 10;

/** Collects the changes made inside `Session.batch`, to evaluate them as one. */
export type ChangeBatch = {
  /** Whether a batch is running and holds changes back. */
  open(): boolean;
  /** Hold the changes of one call back for the end of the batch; false when none is running. */
  hold(names: Iterable<string>): boolean;
  /** Evaluate what the batch has changed so far, for a reader inside it. */
  settle(): void;
  /** Run a batch, or a part of the one that is running. */
  run<T>(run: () => T): T;
};

/**
 * `update` evaluates a change of `names`. A batch has at least the steps its calls would have had one by one, up to a
 * limit, given as `passes`. Twice the calls, because a budget ends at the definition that doesn't fit in it.
 */
export function createChangeBatch(update: (names: ReadonlySet<string>, passes: number) => void): ChangeBatch {
  /** The names changed so far, and by how many calls. */
  let held: Set<string> | undefined;
  let calls = 0;
  const settle = (): void => {
    if (!held?.size) return;
    const names = held, passes = Math.min(2 * calls, MAX_BATCH_PASSES);
    held = undefined;
    calls = 0;
    try { update(names, passes); } finally { held = new Set(); }
  };
  return {
    open: () => !!held,
    hold: names => {
      if (!held) return false;
      for (const name of names) held.add(name);
      calls++;
      return true;
    },
    settle,
    run: run => {
      if (held) return run();
      held = new Set();
      calls = 0;
      try { return run(); } finally {
        // A listener that throws must not leave the session holding later changes.
        try { settle(); } finally { held = undefined; }
      }
    },
  };
}
