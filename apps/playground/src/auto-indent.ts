/**
 * Text for Enter in a textarea (which normalizes line endings to LF).
 * Only inherit the whitespace before the selection, never characters after it.
 * Without indentation, leave Enter to the browser.
 */
export function indentedNewline(text: string, start: number): string | undefined {
  const lineStart = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart, start))![0];
  return indent ? '\n' + indent : undefined;
}

/** Preserve native editing history and the single existing input-event path. */
export function enableAutoIndent(source: HTMLTextAreaElement, onInput: () => void): void {
  let inserting = false;
  source.addEventListener('input', () => { if (!inserting) onInput(); });
  source.addEventListener('keydown', event => {
    // Let the browser handle modified Enter (including Shift+Enter as a literal newline)
    // and IME confirmation. The latter may be reported as key code 229.
    if (event.defaultPrevented || event.key !== 'Enter' || event.shiftKey || event.ctrlKey
      || event.metaKey || event.altKey || event.isComposing || event.keyCode === 229) return;
    const insertion = indentedNewline(source.value, source.selectionStart);
    if (insertion === undefined) return;
    // insertText retains the browser's undo history and emits input, unlike setRangeText.
    // An engine without this command keeps its normal Enter behavior.
    const before = source.value;
    let handled = false;
    inserting = true;
    try {
      handled = source.ownerDocument.execCommand?.('insertText', false, insertion) ?? false;
    } catch { /* unsupported command: keep the browser's ordinary Enter behavior */ }
    finally { inserting = false; }
    // Chromium may emit two input events for the newline and whitespace despite making
    // a single undo transaction. Save/check once, from the completed source.
    const changed = source.value !== before;
    if (handled || changed) event.preventDefault();
    if (changed) onInput();
  });
}
