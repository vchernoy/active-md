import type { RenderMessage } from '@vchernoy/remark-active';
import { sourceLineStarts } from './source-navigation';

// Bound optional main-thread layout separately from the render Worker. The native
// editor, caret status and diagnostic links still work when decoration is unavailable.
const MAX_SOURCE = 200_000;
const MAX_LINES = 20_000;

/** The problems of one logical line: the worst severity, and how many there are. */
export type LineMark = { severity: 'error' | 'warning'; count: number };

/** A text and where each of its logical lines starts. It is the same object for as long as the text is the same. */
export type SourceLines = { readonly text: string; readonly starts: readonly number[] };

/** What the gutter has to show for a text. */
export type GutterContent = {
  /** Something should be shown, but the text is too long for it. */
  unavailable: boolean;
  /** Every line gets its number; otherwise only lines with a mark get a row. */
  numbers: boolean;
  /** Room for the numbers, in digits. At least two, so that the text doesn't move at the tenth line. */
  digits: number;
  /** The marks of problems, by line number counted from 1. */
  marks: ReadonlyMap<number, LineMark>;
  /** The lines that the rows belong to; undefined when there is nothing to draw. */
  lines: SourceLines | undefined;
};

export type GutterState = {
  /** These are the problems of this text. They don't count for any other text. */
  setProblems(text: string, messages: readonly RenderMessage[]): void;
  clearProblems(): void;
  /** What to show for the text in the editor. `numbers`: whether the author wants line numbers. */
  contentOf(text: string, numbers: boolean): GutterContent;
};

/** Same 1-based logical line/column contract as sourceOffset; an error wins over a warning. */
export function diagnosticLineMarks(lines: number, messages: readonly RenderMessage[]): Map<number, LineMark> {
  const marks = new Map<number, LineMark>();
  for (const { line, column, severity } of messages) {
    if (line === undefined || !Number.isSafeInteger(line) || line < 1 || line > lines ||
      (column !== undefined && (!Number.isSafeInteger(column) || column < 1))) continue;
    const old = marks.get(line);
    marks.set(line, { severity: old?.severity === 'error' || severity === 'error' ? 'error' : 'warning', count: (old?.count ?? 0) + 1 });
  }
  return marks;
}

/** Keeps the problems of the last check, and decides with them what the gutter shows. It knows nothing of the page. */
export function createGutterState(): GutterState {
  let problems: { text: string; messages: readonly RenderMessage[] } | undefined;
  // Kept between paints: a scroll paints the same text again.
  let lines: SourceLines | undefined;
  return {
    setProblems(text, messages) { problems = { text, messages }; },
    clearProblems() { problems = undefined; },
    contentOf(text, numbers) {
      if (lines?.text !== text) lines = { text, starts: text.length <= MAX_SOURCE ? sourceLineStarts(text) : [] };
      const count = lines.starts.length;
      const supported = count > 0 && count <= MAX_LINES;
      const messages = problems?.text === text ? problems.messages : [];
      const marks = supported ? diagnosticLineMarks(count, messages) : new Map<number, LineMark>();
      return {
        unavailable: !supported && (numbers || messages.length > 0),
        numbers: numbers && supported,
        digits: Math.max(2, String(count).length),
        marks,
        lines: supported && (numbers || marks.size > 0) ? lines : undefined,
      };
    },
  };
}
