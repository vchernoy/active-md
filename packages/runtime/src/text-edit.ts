/** Commit once per completed IME edit. Intermediate text is private to the field:
 * a partial conversion must never run actions or invalidate an accepted value. */
export function listenTextEdit(input: HTMLInputElement, submit: () => void) {
  let start: string | undefined;
  let completed: string | undefined;
  const composing = () => {
    start = input.value;
    completed = undefined;
  };
  const finish = () => {
    const changed = start !== undefined && input.value !== start;
    start = undefined;
    if (changed && !input.disabled) submit();
    // Some engines also send a final non-composing input event after compositionend.
    completed = input.value;
  };
  const edit = (event: Event) => {
    if (start !== undefined || (event as InputEvent).isComposing) return;
    const duplicate = input.value === completed;
    completed = undefined;
    if (!duplicate && !input.disabled) submit();
  };
  input.addEventListener('compositionstart', composing);
  input.addEventListener('compositionend', finish);
  input.addEventListener('input', edit);
  const clear = () => { start = completed = undefined; };
  const destroy = () => {
    input.removeEventListener('compositionstart', composing);
    input.removeEventListener('compositionend', finish);
    input.removeEventListener('input', edit);
  };
  return { clear, destroy };
}
