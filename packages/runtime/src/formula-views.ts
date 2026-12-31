import { placeholders, substitute } from '@vchernoy/remark-active/tex';
import { SHOWS_MISSING, type View, type ViewContext } from './view.js';

export type FormulaContext = ViewContext & {
  /** Render math for `el` (asynchronously, through the mount's KaTeX queue). */
  math(el: HTMLElement, source: string, display: boolean): void;
};

/** Formulas: <span|div data-active-tex="…{{expr}}…">, only those that use values. */
export function formulaViews(ctx: FormulaContext): View[] {
  const { session, all } = ctx;
  const views: View[] = [];
  for (const el of all<HTMLElement>('[data-active-tex]')) {
    const tex = el.dataset.activeTex ?? '';
    const exprs = placeholders(tex).map(e => session.compile(e, 'math', undefined, SHOWS_MISSING));
    if (!exprs.length && !el.closest('[data-active-when]')) continue;
    const deps = new Set(exprs.flatMap(c => [...c.deps]));
    const display = el.dataset.activeDisplay === 'true';
    views.push({
      el, deps,
      update: () => {
        ctx.math(el, substitute(tex, exprs.map(c => c.evaluate()), ctx.locale), display);
      },
    });
  }
  return views;
}
