import type { ViewContext } from './view.js';

export type ConditionContext = Pick<ViewContext, 'session' | 'all'> & {
  /** Where the page shows a condition's error, by the condition's id. */
  conditionErrors: ReadonlyMap<string | undefined, HTMLElement>;
};

/** The `when` conditions of a scope: they hide and show their elements, outer ones before the ones inside them. */
export type Conditions = {
  deps: readonly string[];
  update(): void;
};

export function bindConditions(ctx: ConditionContext): Conditions {
  const conditions = ctx.all<HTMLElement>('[data-active-when]').map(el => ({ el, compiled: ctx.session.compile(el.dataset.activeWhen ?? '', 'when') }));
  return {
    deps: conditions.flatMap(c => [...c.compiled.deps]),
    update: () => {
      for (const { el, compiled } of conditions) {
        const parent = el.parentElement?.closest('[data-active-when]');
        let depth = 1;
        for (let p = parent; p; p = p.parentElement?.closest('[data-active-when]') ?? null) depth++;
        const allowed = !el.parentElement?.closest('[data-active-when][hidden]') && depth <= 8 && el.dataset.activeWhenDisabled !== 'true';
        const r = allowed ? compiled.evaluate() : undefined;
        const problem = r?.kind === 'error' ? r.message : undefined;
        el.hidden = !allowed || r?.kind !== 'value' || r.value === 0;
        const error = ctx.conditionErrors.get(el.dataset.activeWhenId);
        if (error) { error.hidden = !problem; error.textContent = problem ? `⚠ ${problem}` : ''; }
      }
    },
  };
}
