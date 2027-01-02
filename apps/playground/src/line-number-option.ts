const SETTING = 'active-md.playground.line-numbers.v1';

/**
 * Keeps the checkbox "Line numbers" in the browser's storage, and calls `changed` when the author changes it.
 * The storage can be missing or refuse; then the checkbox starts off and works until the page is closed.
 */
export function rememberLineNumberOption(option: HTMLInputElement, changed: () => void): void {
  const view = option.ownerDocument.defaultView!;
  try { option.checked = view.localStorage.getItem(SETTING) === 'on'; } catch { option.checked = false; }
  option.addEventListener('change', () => {
    try { view.localStorage.setItem(SETTING, option.checked ? 'on' : 'off'); } catch { /* preference only */ }
    changed();
  });
}
