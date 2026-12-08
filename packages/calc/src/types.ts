/** A position in one calc block (or in a binding expression). Offsets are UTF-16 indices. */
export type Span = { block: string; start: number; end: number; line: number; column: number };

type Preparation = { steps?: number; source?: Expr; sourceCost?: number; sourceDepth?: number; guards?: readonly string[] };

export type Expr = Preparation & (
  | { kind: 'num'; value: number; span: Span }
  | { kind: 'ref'; name: string; span: Span }
  | { kind: 'neg'; arg: Expr; span: Span }
  | { kind: 'not'; arg: Expr; span: Span }
  | { kind: 'if'; args: Expr[]; span: Span }
  | { kind: 'bin'; op: '+' | '-' | '*' | '/' | '%' | '^' | '==' | '!=' | '<' | '<=' | '>' | '>=' | 'and' | 'or'; left: Expr; right: Expr; span: Span }
  /** A built-in call, or a user function call (#275) when `target` is set. */
  /** `site`: the call's document line, when it is in a calc block whose line the host gave to `parse` (#286). */
  | { kind: 'call'; fn: string; args: Expr[]; span: Span; target?: UserFunction; site?: number }
  /** `{ defs; result }` (#217): immutable locals visible from their definition to the end of the block. */
  | { kind: 'block'; defs: LocalDefinition[]; result: Expr; span: Span }
);

export type LocalDefinition = { name: string; nameSpan: Span; expr: Expr; span: Span };

/**
 * `fn name(params) { … }` (#275). The body is a block evaluated in its own scope: parameters, its
 * locals, and document names defined above the function, never the caller's locals.
 * `free` is every document name the body reads, directly or through functions it calls; after
 * preparation it holds only the live ones.
 */
export type UserFunction = {
  name: string;
  params: readonly string[];
  paramSpans: readonly Span[];
  body: Expr;
  span: Span;
  free: ReadonlySet<string>;
  /** How deeply evaluating the body nests, with the functions it calls, as the evaluator counts it. */
  depth: number;
};

export type Range = { min: number; max: number };

export type Definition =
  | { kind: 'input'; name: string; default: number; range?: Range; span: Span; deps: ReadonlySet<string> }
  | { kind: 'value'; name: string; expr: Expr; span: Span; deps: ReadonlySet<string> };

export type Severity = 'error' | 'warning';
export type Diagnostic = { severity: Severity; message: string; span: Span; name?: string };

/** `index` is the position in `definitions`, or -1 for a broken definition and for functions (see `Program.functions`). */
export type NameInfo = { kind: 'input' | 'value' | 'function'; span: Span; index: number };

export type Program = {
  /** Original dependency graph, retained for restrictive host evaluation budgets. */
  source?: Program;
  /** Valid definitions, in document order (which is also a valid evaluation order). */
  definitions: readonly Definition[];
  inputs: readonly Extract<Definition, { kind: 'input' }>[];
  /** Valid user functions (#275), in document order. Functions have no result of their own. */
  functions?: ReadonlyMap<string, UserFunction>;
  names: ReadonlyMap<string, NameInfo>;
  /** Names whose definition has an error; their value is that error. */
  broken: ReadonlyMap<string, Diagnostic>;
  diagnostics: readonly Diagnostic[];
};

/** Every name evaluates to a value or an error. (`missing` arrives after v0.) */
export type Result =
  | { kind: 'value'; value: number }
  | { kind: 'error'; message: string; span?: Span };

export type Limits = {
  maxSourceLength: number;
  maxDefinitions: number;
  maxSteps: number;
  maxDepth: number;
};

export const DEFAULT_LIMITS: Limits = {
  maxSourceLength: 64 * 1024,
  maxDefinitions: 2000,
  maxSteps: 1_000_000,
  maxDepth: 200,
};
