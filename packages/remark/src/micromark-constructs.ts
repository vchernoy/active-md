import type { Point } from './nesting-limit.js';

/* The parts of micromark's extension interface that the limit on nesting uses. */

export type State = (code: number | null) => State | undefined;
export type Tokenize = (this: Context, effects: Effects, ok: State, nok: State) => State;
export type Construct = { name?: string; tokenize: Tokenize; continuation?: Construct; concrete?: boolean };
export type Constructs = Record<string, Construct | Construct[] | undefined>;
type Try = (constructs: Constructs | Construct, ok: State, nok: State) => State;
export type Effects = { attempt: Try; check: Try };
/** One for a whole document, also for the parts of it that are parsed as documents of their own. */
export type Parser = { constructs: { document: Constructs } };
export type Context = { now: () => Point; parser: Parser; interrupt?: boolean | undefined };
export type Extension = { document?: Constructs; flow?: Constructs };

/** The constructs of an entry, which is one of them, a list, or nothing. */
export const constructsOf = (entry: Construct | Construct[] | undefined): Construct[] => [entry ?? []].flat();
