/**
 * Counts changes of one kind, such as edits of the text. An answer that comes late, from the render Worker or from
 * encoding a link, asks whether there was a change since its question.
 */
export type Changes = {
  add(): void;
  count(): number;
  /** Remembers this moment. The result says whether there was no change since. */
  since(): () => boolean;
};

export function createChanges(): Changes {
  let count = 0;
  return {
    add() { count++; },
    count: () => count,
    since() {
      const then = count;
      return () => count === then;
    },
  };
}
