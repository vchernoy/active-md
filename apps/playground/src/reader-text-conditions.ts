import { oneLine, QUIZ, type PageReading } from './page-reading';

const UNCHECKED = 'not checked, it is inside a hidden part';

/** Whether each `:::when` condition of the document holds: yes, no, its error, or why it wasn't checked. */
export function conditionLines(doc: HTMLElement, reading: PageReading): string[] {
  const states = new Map<string, string>();
  const errors = new Map(reading.visible('[data-active-when-error]').map(el => [el.dataset.activeWhenError, reading.text(el)]));
  for (const el of doc.querySelectorAll<HTMLElement>('[data-active-when]')) {
    if (el.closest(QUIZ)) continue;
    const condition = oneLine(el.dataset.activeWhen ?? '');
    // The same condition can stand in several places; a place where it was checked says more than one where it wasn't.
    if (!states.has(condition) || states.get(condition) === UNCHECKED) states.set(condition, errors.get(el.dataset.activeWhenId) ?? stateOf(el));
  }
  return [...states].map(([condition, state]) => `${condition}: ${state}`);
}

function stateOf(el: HTMLElement): string {
  if (el.dataset.activeWhenDisabled === 'true') return 'not checked, it is nested too deeply';
  if (el.parentElement?.closest('[hidden]')) return UNCHECKED;
  return el.hidden ? 'no' : 'yes';
}
