import { pageStepsUsed } from '@vchernoy/calc';
import type { StringOutput } from '@vchernoy/remark-active/generator';
import type { View } from './view.js';

export type RefreshContext = {
  textOutput: StringOutput;
  /** Views whose text did not fit the page's budget, shared by its scopes. */
  textRetries: Set<View>;
  /** The page's step limit (#661) stopped the render before its end. */
  unfinished: boolean;
};

const intersects = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].some(x => b.has(x));

/**
 * Decides which views a change redraws, and in what order: views that became visible or read a changed name, then
 * views an earlier pass had to stop. `controls` are views of the controls' own state.
 */
export function createViewRefresh(contents: readonly View[], controls: readonly View[], ctx: RefreshContext): (changed: ReadonlySet<string>, initial: boolean) => void {
  const wasVisible = new WeakMap<HTMLElement, boolean>();
  // Overflow depends on other views' byte use, even for an otherwise constant expression.
  const blocked = (el: HTMLElement): boolean => el.classList.contains('active-text-limit')
    || (el.dataset.activeChart === 'table' && !!el.querySelector('tbody .active-text-limit'))
    || (el.dataset.activeRowLabel !== undefined && !!el.querySelector('.active-bars-list .active-text-limit'));
  for (const v of contents) {
    wasVisible.set(v.el, !v.el.closest('[data-active-when][hidden]'));
    if (blocked(v.el)) ctx.textRetries.add(v);
  }
  // Views the page's step limit (#661) stopped, with the part of the steps used before each: another pass tries a view
  // again, after its own, if it comes to it with more steps left. A render that ran out doesn't say where, so then it
  // is all of them.
  const unfinished = new Map<View, number>(ctx.unfinished ? contents.map(v => [v, Infinity]) : []);
  const update = (v: View): void => {
    const used = pageStepsUsed();
    v.update();
    if (pageStepsUsed() >= 1) unfinished.set(v, used);
    else unfinished.delete(v);
    if (blocked(v.el)) ctx.textRetries.add(v);
    else ctx.textRetries.delete(v);
  };
  // Always initialize a control's live disabled state on first visibility, including at mount. Controls go first: one
  // that ran out of the page's steps would stay disabled.
  const views = [...controls, ...contents];

  /** Release and return the views to redraw, in page order, and remember which views are visible now. */
  const takeChanged = (changed: ReadonlySet<string>, initial: boolean): View[] => {
    // Release old text for every changed view first. Two outputs exchanging a short
    // and a long value must fit independently of which one renders first.
    const pending: View[] = [];
    for (const v of views) {
      const visible = !v.el.closest('[data-active-when][hidden]');
      if (visible && (!wasVisible.get(v.el) || (!initial && intersects(v.deps, changed)))) {
        ctx.textOutput.release(v.el);
        pending.push(v);
      }
      wasVisible.set(v.el, visible);
    }
    return pending;
  };

  /**
   * One pass only, across the document and its quiz scopes. Retry previously blocked
   * views when an unrelated edit frees space, without rerunning successful bindings.
   */
  const retryText = (pending: readonly View[]): void => {
    const refreshed = new Set(pending);
    const readers = new Set<View>();
    for (const v of ctx.textRetries) {
      if (refreshed.has(v) || v.el.closest('[data-active-when][hidden]')) continue;
      ctx.textOutput.release(v.el);
      update(v);
      for (const reader of v.readers ?? []) readers.add(reader);
    }
    for (const reader of readers) update(reader);
  };

  return (changed, initial) => {
    const before = ctx.textOutput.retainedBytes;
    const pending = takeChanged(changed, initial);
    // Views stopped by the page's limit are tried again in page order, after the changed ones. A chart named by a live
    // label is drawn once, after its labels: a second drawing could run out of steps where the first did not.
    const drawn = new Set(pending);
    const retry = (v: View, stoppedAt: number): void => {
      if (pageStepsUsed() >= 1 || pageStepsUsed() >= stoppedAt || drawn.has(v) || v.el.closest('[data-active-when][hidden]')) return;
      ctx.textOutput.release(v.el);
      update(v);
      for (const reader of v.readers ?? []) if (!drawn.has(reader) && !unfinished.has(reader)) unfinished.set(reader, Infinity);
    };
    if (!initial) for (const [v, stoppedAt] of [...unfinished]) {
      if (!v.readers?.some(reader => drawn.has(reader))) continue;
      retry(v, stoppedAt);
      drawn.add(v);
    }
    for (const v of pending) update(v);
    if (!initial && unfinished.size) for (const v of views) {
      const stoppedAt = unfinished.get(v);
      if (stoppedAt !== undefined) retry(v, stoppedAt);
    }
    if (ctx.textOutput.retainedBytes < before && ctx.textRetries.size) retryText(pending);
  };
}
