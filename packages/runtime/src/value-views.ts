import { parseFormat, type Format, type ScalarResult } from '@vchernoy/calc';
import { MISSING_TEXT } from '@vchernoy/remark-active/chart';
import { STRING_OUTPUT_LIMIT, cellText, cellUnits, type CellUnits } from '@vchernoy/remark-active/generator';
import { SHOWS_MISSING, type TextViewContext, type View } from './view.js';

/** How many times the page repeats a live value's text: a stacked chart's legend names each segment, and so does every bar's text. */
export function textCopies(el: HTMLElement): number {
  const fig = el.closest('.active-bars-key')?.closest('figure');
  return fig ? 1 + fig.querySelectorAll('.active-bars-list > li').length : 1;
}

function showResult(el: HTMLElement, result: ScalarResult, format: Format, locale: string | undefined, units?: CellUnits): void {
  const text = result.kind === 'none' ? MISSING_TEXT : result.kind === 'string' ? result.value : result.kind === 'value' ? cellText(result.value, format, locale, units) : `⚠ ${result.message}`;
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('active-error', result.kind === 'error');
}

/** Live values, also in table cells and chart labels: <output data-active-value="expr" data-active-format="…" data-active-good="cond" data-active-bad="cond">. */
export function valueViews(ctx: TextViewContext): View[] {
  const { session, all } = ctx;
  const views: View[] = [];
  for (const el of all<HTMLElement>('[data-active-value]')) {
    const expression = el.dataset.activeValue ?? '';
    // Outputs and chart labels (#605) can display plain text; the renderer refuses a string where only a number fits.
    const compiled = session.compileDisplay(expression, 'value', undefined, SHOWS_MISSING);
    const format = parseFormat(el.dataset.activeFormat);
    const units = cellUnits(el.dataset.activeValuePrefix, el.dataset.activeValueSuffix);
    // Tone (#170): bad wins over good; an error in either condition, or a missing number, gives no tone.
    const tones = (['bad', 'good'] as const).flatMap(key => {
      const raw = key === 'bad' ? el.dataset.activeBad : el.dataset.activeGood;
      return raw ? [{ key, compiled: session.compile(raw, 'value') }] : [];
    });
    const copies = textCopies(el);
    views.push({
      el, deps: new Set([...compiled.deps, ...tones.flatMap(t => [...t.compiled.deps])]),
      update: () => {
        const raw = typeof format === 'string' ? { kind: 'error' as const, message: format } : compiled.evaluate();
        const result = raw.kind === 'string' && el.dataset.activeFormat !== undefined
          ? { kind: 'error' as const, message: 'format requires a number' } : ctx.textOutput.accept(raw, el, copies);
        if (result.kind === 'string') el.dir = 'auto';
        else if (el.dir === 'auto') el.removeAttribute('dir');
        el.classList.toggle('active-text-limit', result.kind === 'error' && result.message === STRING_OUTPUT_LIMIT);
        showResult(el, result, typeof format === 'string' ? { kind: 'auto' } : format, ctx.locale, units);
        const checked = tones.map(t => ({ key: t.key, r: t.compiled.evaluate() }));
        const tone = result.kind === 'error' || result.kind === 'none' || checked.some(c => c.r.kind === 'error') ? undefined : checked.find(c => c.r.kind === 'value' && c.r.value !== 0)?.key;
        el.classList.toggle('active-tone-good', tone === 'good');
        el.classList.toggle('active-tone-bad', tone === 'bad');
      },
    });
  }
  return views;
}
