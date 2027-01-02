/** The line that tells the reader what happened. A new message replaces the last one. */
export type StatusLine = {
  say(text: string): void;
  /** A hint for someone who is about to write: it goes away with the first edit, unless something else was said since. */
  sayUntilEdit(text: string, source: HTMLTextAreaElement): void;
};

export function createStatusLine(line: HTMLElement): StatusLine {
  const say = (text: string) => { line.textContent = text; };
  return {
    say,
    sayUntilEdit(text, source) {
      say(text);
      source.addEventListener('input', () => { if (line.textContent === text) say(''); }, { once: true });
    },
  };
}
