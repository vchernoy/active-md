import { ACTIVE_STYLES, activeStyle, type ActiveStyle } from '@vchernoy/active-runtime';
import { readStored, writeStored } from './storage';

// How the page looks is the reader's choice, kept in this browser. These preferences stay out of shared URLs.

const STYLE_KEY = 'active-md.playground.style.v1';
const LEGACY_SKETCH_KEY = 'active-md.playground.sketch.v1';

/**
 * Appearance and Density: the choice is an attribute on the root element, without one for the first choice.
 * Restores only a choice that the control has.
 */
export function rememberRootChoice(select: HTMLSelectElement, attribute: 'theme' | 'density'): void {
  const key = `active-md.playground.${select.id}.v1`;
  const apply = () => {
    const root = document.documentElement;
    if (select.selectedIndex === 0) delete root.dataset[attribute];
    else root.dataset[attribute] = select.value;
  };
  const saved = readStored(key);
  if (saved && Array.from(select.options).some(option => option.value === saved)) select.value = saved;
  apply();
  select.addEventListener('change', () => {
    apply();
    writeStored(key, select.value);
  });
}

/**
 * Optional document style (runtime styles.css): one attribute on the document's container, so it
 * switches instantly and survives re-rendering. 0.12's Hand-drawn toggle becomes the "sketch" style.
 */
export function rememberDocumentStyle(select: HTMLSelectElement, doc: HTMLElement): void {
  for (const style of ACTIVE_STYLES) select.add(new Option(style.label, style.id));
  const apply = (style: ActiveStyle) => {
    // Reuse the document palette for the toolbar, source pane and dialogs.
    for (const element of [doc, document.body]) {
      if (style === 'plain') delete element.dataset.activeStyle;
      else element.dataset.activeStyle = style;
    }
    select.value = style;
  };
  apply(activeStyle(readStored(STYLE_KEY) ?? (readStored(LEGACY_SKETCH_KEY) === 'on' ? 'sketch' : 'plain')));
  select.addEventListener('change', () => {
    const style = activeStyle(select.value);
    apply(style);
    writeStored(STYLE_KEY, style);
  });
}
