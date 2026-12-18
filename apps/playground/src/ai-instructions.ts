// Deliberately independent of the editor, reader state, share options and URL.
const prompt = [
  'Create an interactive ActiveMD document for the topic I give you. Ask for the topic if missing.',
  'Use the syntax and examples at https://vchernoy.xyz/active-md/llms.txt.',
  'Return Markdown with fenced calc blocks. Define each name once before use.',
  'Declare adjustable values with input, then put labeled controls and :value results outside the blocks.',
  'State units and assumptions, guard division by zero and check defaults, boundaries and zero cases.',
  'Use no JavaScript, JSX or raw HTML.',
].join(' ');

export function setupAIInstructions(button: HTMLElement, fallback: HTMLDialogElement, say: (message: string) => void): void {
  const manual = fallback.querySelector('textarea')!;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      say('AI instructions copied. Paste them into your assistant and add your topic.');
    } catch {
      manual.value = prompt;
      fallback.showModal();
      manual.focus();
      manual.select();
    }
  });
}
