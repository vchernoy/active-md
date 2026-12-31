import type { Session } from '@vchernoy/calc';
import { barViews } from './bar-views.js';
import { chartTitleViews } from './chart-title-views.js';
import { bindConditions, type ConditionContext } from './conditions.js';
import { flowViews } from './flow-views.js';
import { formulaViews, type FormulaContext } from './formula-views.js';
import { gridViews } from './grid-views.js';
import { lineViews } from './line-views.js';
import { createLiveLabels } from './live-labels.js';
import { meterViews } from './meter-views.js';
import { numberLineViews } from './number-line-views.js';
import { pieViews } from './pie-views.js';
import { shapeViews } from './shape-views.js';
import { tableViews } from './table-views.js';
import { valueViews } from './value-views.js';
import type { View, ViewContext } from './view.js';
import { createViewRefresh, type RefreshContext } from './view-refresh.js';

/** What a scope of bindings needs from its mount. */
export type ScopeContext = RefreshContext & Pick<ViewContext, 'locale'> & Pick<FormulaContext, 'math'> & Pick<ConditionContext, 'conditionErrors'>;

/** The views and `when` conditions under some roots, bound to one session (#301: quiz groups bind their own). */
export type Scope = {
  /** Every name the scope's bindings read directly. */
  deps: ReadonlySet<string>;
  /** Re-evaluate conditions and update views that became visible or whose deps changed. */
  refresh(changed: ReadonlySet<string>, initial?: boolean): void;
};

/**
 * Build the views and conditions found under `roots` (elements for which `include` holds), bound to `session`.
 * The document scope excludes elements inside mounted quiz questions; each quiz group builds its own.
 */
export function buildScope(roots: readonly HTMLElement[], session: Session, page: ScopeContext, include: (el: HTMLElement) => boolean, controlViews: View[] = []): Scope {
  const all = <T extends HTMLElement>(selector: string): T[] => roots.flatMap(root => [...root.querySelectorAll<T>(selector)]).filter(include);
  const ctx = { ...page, session, all };
  const values = valueViews(ctx);
  const live = createLiveLabels(values);
  // The order is the order of compiling, drawing and retrying: values come first, since the charts read their text.
  const views: View[] = [
    ...values,
    ...numberLineViews(ctx),
    ...meterViews(ctx),
    ...gridViews(ctx),
    ...shapeViews(ctx),
    ...pieViews(ctx),
    ...barViews(ctx, live),
    ...chartTitleViews(ctx, live),
    ...tableViews(ctx),
    ...lineViews(ctx, live),
    ...flowViews(ctx),
    ...formulaViews(ctx),
  ];
  const conditions = bindConditions(ctx);
  const refreshViews = createViewRefresh(views, controlViews, page);
  return {
    deps: new Set([...[...controlViews, ...views].flatMap(v => [...v.deps]), ...conditions.deps]),
    refresh: (changed, initial = false) => {
      conditions.update();
      refreshViews(changed, initial);
    },
  };
}
