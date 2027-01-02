import { endsLine, isDoubtful, texReader, type TexPiece } from './tex-source.js';

/**
 * How many arguments of a command count as text. The boxes at the end take a color or a length before their text; no
 * number in one of those needs the parentheses of math either.
 */
const TEXT_ARGUMENTS: ReadonlyMap<string, number> = new Map([
  ...['text', 'textrm', 'textsf', 'texttt', 'textnormal', 'textbf', 'textit', 'textup', 'emph', 'textmd', 'textsc', 'mbox', 'hbox', 'operatorname',
    'fbox', 'reflectbox', 'angl'].map(name => [name, 1] as const),
  ['colorbox', 2], ['raisebox', 2], ['fcolorbox', 3],
]);

/**
 * Tells which placeholders of a formula are set as text: in the argument of a command such as `\text`, in a comment or
 * in a `\verb`. Inserting `\left` there would turn a valid numeric label into a KaTeX error. Ask for the placeholders
 * from left to right, each one once: the formula is read only forward, so all answers together take linear time.
 * After a line that KaTeX may take for literal in part (`isDoubtful`) nobody can tell, and the answer is no: a value set
 * as math is right in text too, as KaTeX chooses.
 */
export function textModeReader(tex: string): (placeholder: { start: number; end: number }) => boolean {
  const read = texReader(tex);
  /** The open groups. `after`: the text arguments that the command before the group still takes when it closes. */
  const groups: { text: boolean; after: number }[] = [{ text: false, after: 0 }];
  const inText = (): boolean => groups[groups.length - 1]!.text;
  /** The text arguments that the last command still takes. */
  let awaited = 0;
  let cursor = 0, literalUntil = 0;
  /** Whether this line is such a one, and whether one before it was. */
  let doubtful = false, unsure = false;

  const takeArgument = (): void => { awaited = Math.max(0, awaited - 1); };
  const step = (piece: TexPiece): void => {
    const { kind, text, end } = piece;
    if (isDoubtful(piece)) doubtful = true;
    if (endsLine(piece)) unsure ||= doubtful;
    if (kind === 'comment' || kind === 'verbatim') literalUntil = end;
    if (kind === 'command' || kind === 'verbatim') awaited = TEXT_ARGUMENTS.get(text) ?? 0;
    if (kind !== 'character') return;
    if (text === '{') {
      groups.push({ text: inText() || awaited > 0, after: Math.max(0, awaited - 1) });
      awaited = 0;
    } else if (text === '}') {
      awaited = groups.length > 1 ? groups.pop()!.after : 0;
    } else if (!/\s/.test(text)) takeArgument();
  };

  return ({ start, end }) => {
    while (cursor < start) {
      const piece = read(cursor);
      step(piece);
      cursor = piece.end;
    }
    const textMode = start < literalUntil || (!unsure && (inText() || awaited > 0));
    // Literal text may have been read past the placeholder. Its value is one group, so it can be an argument itself.
    cursor = Math.max(cursor, end);
    takeArgument();
    return textMode;
  };
}
