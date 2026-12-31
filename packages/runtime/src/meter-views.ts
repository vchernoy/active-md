import { formatNumber } from '@vchernoy/calc';
import { formatOf, numberOf, type View, type ViewContext } from './view.js';

/** Meters (#168): <div|span data-active-meter="expr"> with a native <meter> and a text value. */
export function meterViews(ctx: ViewContext): View[] {
  const { session, all } = ctx;
  const views: View[] = [];
  for (const el of all<HTMLElement>('[data-active-meter]')) {
    const compiled = session.compile(el.dataset.activeMeter ?? '', 'value');
    const format = formatOf(el.dataset.activeFormat);
    const meter = el.querySelector('meter');
    const text = el.querySelector<HTMLElement>('.active-meter-value');
    views.push({
      el, deps: compiled.deps,
      update: () => {
        const v = numberOf(compiled.evaluate());
        if (meter) { if (typeof v === 'number') meter.value = v; else meter.removeAttribute('value'); }
        if (text) {
          const message = typeof v === 'number' ? formatNumber(v, format, ctx.locale) : `⚠ ${v}`;
          if (text.textContent !== message) text.textContent = message;
          text.classList.toggle('active-error', typeof v === 'string');
        }
      },
    });
  }
  return views;
}
