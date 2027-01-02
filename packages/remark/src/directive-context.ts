import type { CompiledRows, Diagnostic, Format, RowsResult, RowsSpec, ScalarResult, createSession } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { Paragraph } from 'mdast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import type { Generator } from './generated-rows.js';
import type { Piece } from './pieces.js';

export type Directive = TextDirective | LeafDirective | ContainerDirective;
export type Session = ReturnType<typeof createSession>;
export type CompiledExpr = ReturnType<Session['compile']>;
export type NodePosition = { position?: { start: { line: number; column: number } } | undefined };
export type Place = { line: number; column: number } | undefined;
/** A problem in the structure of the document, found before anything is evaluated. */
export type NodeProblem = { message: string; node: NodePosition };
export type AtFn = (node: NodePosition) => Place;
export type ReportFn = (d: Pick<Diagnostic, 'message' | 'severity'>, place: Place) => void;

/** For an expression whose value is shown, never decided on: a missing number (#547) is then a result, not an error. */
export const SHOWS_MISSING = { missing: true } as const;

/**
 * A chart title or item label (#240): its current text (for text alternatives), its name in messages (a live label's
 * source, #392), an identity for comparisons, and its markup. Evaluation stays in the shared document context.
 */
export type ChartLabel = { text: string; name: string; key: string; content: ElementContent[] };

/** Common document helpers shared by extracted directive renderers (#775). */
export type DirectiveBaseContext = {
  at: AtFn;
  report: ReportFn;
  isVisible: (node: object) => boolean;
};

/** How a container that can't be rendered says so: a note takes its place, its lines included. */
export type BlockErrors = {
  /** The author is told too, but not of a block in a hidden branch. `source`: the line with the problem, if it isn't the block's own. */
  failBlock: (node: ContainerDirective, message: string, source?: NodePosition) => void;
  /** For a limit of the whole page (`PageLimit`). The author is told in any case, as a block in a hidden branch counts too. */
  overLimit: (node: ContainerDirective, message: string) => void;
};

/** Shared helpers for row-generating directives (`:::table`, `:::line`, generated `:::bars`) (#775). */
export type RowsDirectiveContext = DirectiveBaseContext & BlockErrors & {
  locale: string | undefined;
  session: Session;
  generatorOf: (attrs: Record<string, string | null | undefined>, what: string) => Generator | string;
  rowsSpec: (g: Generator, cells: readonly string[]) => RowsSpec;
  chainProblem: (rows: CompiledRows<ScalarResult>) => string | undefined;
  warnRowShadow: (node: ContainerDirective, what: string) => void;
  showRows: <T extends ScalarResult>(node: ContainerDirective, name: string, rows: CompiledRows<T>, g: Generator) => RowsResult<T> | undefined;
  rowProperties: (g: Generator) => Record<string, string>;
  toHast: (piece: Piece | string) => ElementContent;
};

/** Helper signatures shared across chart/visual renderers (#775). */
export type ControlLabelFn = (node: Directive | Paragraph) => string;
export type FormatAttrFn = (raw: string | null | undefined) => Format | string;
export type LiveAttrFn = (raw: string | null | undefined, what: string) => CompiledExpr | string;
export type ConstantControlValueFn = (raw: string, field: string) => number | string;
export type ShowErrorFn = (node: Directive, message: string, source?: NodePosition) => void;
export type CaptionFn = (title: string | ChartLabel) => ElementContent;
export type ChartTitleFn = (node: ContainerDirective, shown: boolean) => ChartLabel;
export type ChartLabelFn = (node: LeafDirective | Paragraph, shown: boolean, copies?: number) => ChartLabel;
