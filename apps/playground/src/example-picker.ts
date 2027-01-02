import { EXAMPLES, findExample, type Example } from './examples';
import type { PageAddress } from './page-address';

/**
 * Examples picker (#203): every file in examples/, labelled, ordered and grouped by examples/README.md. On the
 * regular Playground the default example replaces the draft (after confirmation), as Example always
 * did; any other example opens at its own ?example= address, so the draft is kept. Choosing the
 * example already shown resets it to the authored text.
 */
export function enableExamplePicker(picker: HTMLSelectElement, { address, source, mayLeave, replaceText }: {
  address: Pick<PageAddress, 'example' | 'home'>;
  source: HTMLTextAreaElement;
  /** Asks the question if leaving loses edits. Leaving the regular Playground keeps the saved draft. */
  mayLeave: (question: string) => boolean;
  /** Shows the example's text on this page. */
  replaceText: (text: string) => void;
}): void {
  listExamples(picker, EXAMPLES);
  picker.value = '';
  picker.addEventListener('change', () => {
    const chosen = findExample(picker.value);
    picker.value = '';
    if (!chosen) return;
    if (chosen.id !== address.example.id) {
      if (mayLeave('Open another example? Your edits to this one are not saved.')) location.assign(`${address.home}?example=${chosen.id}`);
      return;
    }
    const edited = source.value !== chosen.text && source.value.trim() !== '';
    if (!edited || confirm('Replace your text with the example?')) replaceText(chosen.text);
  });
}

/** One <optgroup> per index heading: the browser draws each group's name as a separator. */
function listExamples(picker: HTMLSelectElement, examples: readonly Example[]): void {
  for (const { id, label, group } of examples) {
    let optgroup = picker.lastElementChild;
    if (!(optgroup instanceof HTMLOptGroupElement) || optgroup.label !== group) {
      optgroup = document.createElement('optgroup');
      (optgroup as HTMLOptGroupElement).label = group;
      picker.append(optgroup);
    }
    optgroup.append(new Option(label, id));
  }
}
