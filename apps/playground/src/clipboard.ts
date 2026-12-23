/** Copy `text`, or select it in a dialog's textarea for manual copying when the clipboard is unavailable. */
export async function copyOrShow(text: string, fallback: HTMLDialogElement, copied: () => void): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    copied();
  } catch {
    const manual = fallback.querySelector('textarea')!;
    manual.value = text;
    fallback.showModal();
    manual.focus();
    manual.select();
  }
}
