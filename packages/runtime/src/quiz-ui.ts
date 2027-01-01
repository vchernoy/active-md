import { DEFAULT_LIMITS } from '@vchernoy/calc';
import { mountQuizGroup, type MountedQuizGroup, type QuizGroupHost } from './quiz-group.js';
import { INERT, type QuizPlan } from './quiz-plan.js';
import { isRecord } from './quiz-restore.js';
import { stateEntries, type QuizState } from './quiz-state.js';

export { planQuizzes } from './quiz-plan.js';
export type { QuizSeedSource } from './quiz-seed.js';

export type QuizHost = QuizGroupHost & {
  onState: ((state: QuizState) => void) | undefined;
};

export type MountedQuizzes = {
  state(): QuizState;
  /** Every group back to Not started; notifies `onState` once. */
  reset(): void;
  destroy(): void;
};

/** Restore host state per group (#301): stale or invalid entries leave their group Not started. */
function restoreGroups(groups: readonly MountedQuizGroup[], state: unknown): void {
  const restored = new Set<string>();
  for (const raw of stateEntries(state, DEFAULT_LIMITS.maxDefinitions)) {
    try {
      if (!isRecord(raw) || typeof raw.group !== 'string' || restored.has(raw.group)) continue;
      const group = groups.find(candidate => candidate.id === raw.group);
      if (!group) continue;
      restored.add(raw.group);
      if (!group.restore(raw)) group.reset();
    } catch { /* A throwing host object is an invalid entry. */ }
  }
}

/**
 * One Start / Check / Retake button per quiz group (#48, #301). The manifest comes from the host, never from
 * the HTML. At Start a group takes a snapshot of every input its questions, answers and conditions read, draws
 * its seed (if bound) and binds its questions to its own session holding that snapshot, so later input changes,
 * Reset of other values or host setters never change a started or checked attempt. Draft answers reveal
 * nothing; Check grades from the snapshot and freezes the group; Retake takes a new snapshot and reopens it.
 */
export function mountQuizzes(plan: QuizPlan, host: QuizHost, restore?: unknown): MountedQuizzes {
  const groups: MountedQuizGroup[] = [];
  // Mounting, restoring and a reset of every group are not reported one by one.
  let quiet = true;
  let destroyed = false;
  const state = (): QuizState => Object.freeze({ version: 1, groups: Object.freeze(groups.map(group => group.capture())) });
  const emit = (): void => {
    if (quiet || !host.onState) return;
    const current = state();
    try { host.onState(current); } catch { /* Host notification failure must not break the quiz. */ }
  };
  for (const planned of plan.groups) {
    const group = mountQuizGroup(planned, plan.manifest, host, emit);
    if (group) groups.push(group);
    else planned.status.textContent = INERT;
  }
  restoreGroups(groups, restore);
  const unsubscribe = host.session.subscribe(() => { for (const group of groups) group.inputsChanged(); });
  quiet = false;
  return {
    state,
    reset: () => {
      quiet = true;
      for (const group of groups) group.reset();
      quiet = false;
      emit();
    },
    destroy: () => {
      // A second call must not touch what was mounted on the same DOM since.
      if (destroyed) return;
      destroyed = true;
      quiet = true;
      for (const group of groups) group.destroy();
      unsubscribe();
    },
  };
}
