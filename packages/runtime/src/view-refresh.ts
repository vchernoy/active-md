import type { StringOutput } from '@vchernoy/remark-active/generator';
import { createTextRetries } from './text-retries.js';
import { createUnfinishedViews } from './unfinished-views.js';
import { createViewChanges } from './view-changes.js';
import type { View } from './view.js';

export type RefreshContext = {
  textOutput: StringOutput;
  /** Views whose text did not fit the page's budget, shared by its scopes. */
  textRetries: Set<View>;
  /** The page's step limit (#661) stopped the render before its end. */
  unfinished: boolean;
};

/**
 * Decides which views a change redraws, and in what order: views that became visible or read a changed name, then
 * views an earlier pass had to stop. `controls` are views of the controls' own state.
 */
export function createViewRefresh(contents: readonly View[], controls: readonly View[], { textOutput, textRetries, unfinished }: RefreshContext): (changed: ReadonlySet<string>, initial: boolean) => void {
  // Always initialize a control's live disabled state on first visibility, including at mount. Controls go first: one
  // that ran out of the page's steps would stay disabled.
  const views = [...controls, ...contents];
  const changes = createViewChanges(views, contents);
  const steps = createUnfinishedViews(views, unfinished ? contents : []);
  const texts = createTextRetries(textRetries);
  for (const v of contents) texts.note(v);

  const draw = (v: View): void => {
    steps.draw(v);
    texts.note(v);
  };
  const redraw = (v: View): void => {
    textOutput.release(v.el);
    draw(v);
  };

  return (changed, initial) => {
    const before = textOutput.retainedBytes;
    const pending = changes.take(changed, initial);
    // Release old text for every changed view first. Two outputs exchanging a short
    // and a long value must fit independently of which one renders first.
    for (const v of pending) textOutput.release(v.el);
    if (initial) for (const v of pending) draw(v);
    else {
      const done = steps.retryLabels(pending, redraw);
      for (const v of pending) draw(v);
      steps.retryRest(done, redraw);
    }
    // Overflow depends on other views' byte use, even for an otherwise constant expression: an unrelated edit can free
    // the space. One pass only, across the document and its quiz scopes, without rerunning successful bindings.
    if (textOutput.retainedBytes < before) for (const reader of texts.retry(pending, redraw)) draw(reader);
  };
}
