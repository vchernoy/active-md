import type { Session } from '@vchernoy/calc';
import { isRadioGroup, isSelect } from './control-kinds.js';
import type { DocumentControls } from './document-controls.js';
import { announceBox, boxOf } from './number-box.js';
import type { View } from './view.js';

/**
 * Disabled state is a view. Keep hidden branches dormant until their enclosing conditions allow a reveal.
 * `restore` puts the rendered state back.
 */
export function disabledViews(session: Session, controls: DocumentControls['controls']): { views: View[]; restore(): void } {
  const views: View[] = [];
  const cleanups: (() => void)[] = [];
  for (const [name, inputs] of controls) for (const input of inputs) {
    if (isSelect(input) || isRadioGroup(input) || input.dataset.activeDisabled === undefined) continue;
    const compiled = session.compile(input.dataset.activeDisabled, 'disabled');
    const error = input.closest('label')?.querySelector<HTMLElement>('[data-active-disabled-error]');
    const initialError = error?.textContent ?? '';
    const initiallyDisabled = input.disabled;
    const hostDisabled = initiallyDisabled && input.dataset.activeDisabledDefault !== 'true';
    const update = () => {
      const result = compiled.evaluate();
      input.disabled = hostDisabled || result.kind !== 'value' || result.value !== 0;
      const box = boxOf(input);
      const value = session.get(name);
      if (box && value?.kind === 'value') announceBox(input, value.value, box);
      if (error) {
        error.classList.toggle('active-error', result.kind === 'error');
        error.hidden = result.kind !== 'error';
        error.textContent = result.kind === 'error' ? `disabled: ${result.message}` : '';
      }
    };
    views.push({ el: input, deps: compiled.deps, update });
    cleanups.push(() => {
      input.disabled = initiallyDisabled;
      if (error) {
        error.classList.toggle('active-error', !!initialError);
        error.hidden = !initialError;
        error.textContent = initialError;
      }
    });
  }
  return { views, restore: () => { for (const restore of cleanups) restore(); } };
}
