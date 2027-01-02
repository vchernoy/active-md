import type { InputConstraint } from './input-constraints.js';

/** A position in one calc block (or in a binding expression). Offsets are UTF-16 indices. */
export type Span = { block: string; start: number; end: number; line: number; column: number };

type Preparation = { steps?: number; source?: Expr; sourceCost?: number; sourceDepth?: number; guards?: readonly string[] };

export type Expr = Preparation & (
  | { kind: 'str'; value: string; span: Span }
  /** `unread`: it stands for an argument that its function never reads, so messages don't show it. */
  | { kind: 'num'; value: number; unread?: true; span: Span }
  /** `none` (#547): a number that is missing. The only value that `??` and `isNone` treat apart. */
  | { kind: 'none'; span: Span }
  /** `left ?? right` (#547): `left`, or `right` when `left` is missing. `right` is evaluated only then. */
  | { kind: 'coalesce'; left: Expr; right: Expr; span: Span }
  /** `shown`, here and below: what messages call a private name of a library, which the document can have too (#869). */
  | { kind: 'ref'; name: string; shown?: string; span: Span }
  | { kind: 'neg'; arg: Expr; span: Span }
  | { kind: 'not'; arg: Expr; span: Span }
  | { kind: 'if'; args: Expr[]; span: Span }
  /**
   * `compareSteps`: for `==` and `!=` on records (#327), the field comparisons it costs at run time,
   * on top of its operands; Infinity when the shape depends on a call (a parameter's type).
   * For `in` (#423), the field comparisons of each element compared.
   * `e in xs` (#423): 1 when some element of the array `xs` is `== e`, otherwise 0. `e not in xs` is
   * a `not` of it.
   * `compareArrays`: `==` or `!=` on two arrays (#507), compared by length, then element by element:
   * `compareSteps` is then what each element pair costs beyond its own step.
   */
  | { kind: 'bin'; op: '+' | '-' | '*' | '/' | '%' | '^' | '==' | '!=' | '<' | '<=' | '>' | '>=' | 'and' | 'or' | 'in'; left: Expr; right: Expr; span: Span; compareSteps?: number; compareArrays?: true }
  /** A built-in call, or a user function call (#275) when `target` is set. */
  /** `site`: the call's document line, when it is in a calc block whose line the host gave to `parse` (#286), or the name of the host's module it is in (#783). */
  /** `locale`: what a call to `text` (#551) prints its number with; en-US when absent. */
  | { kind: 'call'; locale?: string; fn: string; moduleKeys?: readonly string[]; qualifier?: string; authored?: { name: string; hidden: number }; args: Expr[]; span: Span; target?: UserFunction; shown?: string; site?: number | string }
  /** `{ defs; result }` (#217): immutable locals visible from their definition to the end of the block. */
  | { kind: 'block'; defs: LocalDefinition[]; result: Expr; span: Span }
  /**
   * `{ field: expr, … }` and `expr.field` (#298). The parser resolves both before analysis
   * (`records.ts`), so the simplifier, the evaluator and hosts never see them.
   */
  | { kind: 'record'; fields: RecordField[]; span: Span }
  | { kind: 'field'; of: Expr; name: string; nameSpan: Span; span: Span }
  /**
   * `base with rec` replaces fields; `base with new rec` adds them (#323). `opSpan`: the `with` (and
   * `new`). `names`: the right side's fields, known from its type, so that each side is evaluated
   * only when a field it supplies is read. `all`: every field of the result, in order, when the
   * base's fields are known too (not an open parameter), so `==` needn't evaluate the base (#328).
   * `unknown`: the types don't know the fields of a side and say nothing about it, as it has an error or is a part of an
   * empty list's records. Evaluation reads the base first, for its error; if it has a value, the fields are checked then (#964).
   */
  | { kind: 'with'; base: Expr; rec: Expr; add: boolean; opSpan: Span; span: Span; names?: readonly string[]; all?: readonly string[]; unknown?: true }
  /** `[a, b, c]` (#376): an array of numbers or of records (#507), computed when it is read. */
  | { kind: 'array'; items: Expr[]; span: Span }
  /**
   * `for name in source if filter do body` (#376): an array of `body` for each element of `source`
   * that passes `filter`. `name` is visible only in `filter` and `body`.
   */
  | { kind: 'for'; name: string; nameSpan: Span; source: Expr; filter?: Expr; body: Expr; span: Span; doFilter?: Span }
  /**
   * `fold state = init for name in source do body` and `scan …` (#451): the state starts at `init`,
   * and for each element of `source` becomes `body`, which sees `state` and `name`. `fold` is the
   * final state; `scan` the array of the states after each element. The state is a number or a
   * record (#482); the source is an array of numbers or of records (CALC-NESTED milestone 4a).
   */
  /** `shared`: a record-valued fold (#482); in document scope its value is computed once per pass and shared by the fields read from it. */
  | { kind: 'loop'; mode: 'fold' | 'scan'; state: string; stateSpan: Span; init: Expr; name: string; nameSpan: Span; over: Expr; body: Expr; span: Span; shared?: object;
    /** Fields copied into each record state, nested ones included (#482): a step each. Infinity when the type is known only at the call. */
    stateFields?: number;
    /** The state's type, if that or a step's isn't fully known: the initial value or a step has an error that is reported elsewhere, or is an element of []. */
    open?: FieldType | 'unknown' }
  /**
   * The missing else-branch of an `if` at the end of a `for` body (#396): this element is left out.
   * The parser only builds it there, and only where the body's value is the result (a tail position).
   */
  | { kind: 'skip'; span: Span }
  /** `of[index]` (#406): the element at a whole-number index from 0 of an array of numbers. */
  | { kind: 'index'; of: Expr; index: Expr; span: Span }
  /**
   * A read of the document array `name` (#376). Its expression is in `cell`, filled once the array
   * is checked, and is evaluated in document scope, so a consumer's locals never capture its names
   * and calls in it keep the functions visible at its definition. An empty cell means the array
   * has an error.
   */
  | { kind: 'arrayRef'; name: string; shown?: string; cell: ArrayCell; span: Span }
);

/** The expressions of one kind. */
export type ExprOf<K extends Expr['kind']> = Extract<Expr, { kind: K }>;

/** The checked, call-bound expression of a document array (#376); empty while it has an error. */
export type ArrayCell = { expr?: Expr };

export type RecordField = { name: string; nameSpan: Span; expr: Expr };

/**
 * A record's shape: its fields in written order, each a number, a nested record (#298), or an
 * array (CALC-NESTED milestone 4b): `'array'` of numbers, `{ rows }` of records, or `'empty'` for
 * `[]`, whose element type is still open.
 */
export type Shape = ReadonlyMap<string, FieldType>;
/** The type of one record field (see `Shape`). */
export type FieldType = 'string' | 'number' | Shape | ArrayType;
/**
 * An array's type: of numbers (`'array'`), of records (`{ rows }`), of arrays (`{ of }`, CALC-NESTED
 * milestone 4c), or `'empty'` for `[]`, whose element type is still open.
 */
export type ArrayType = 'strings' | 'array' | 'empty' | RowsOf | ArraysOf;
/** The type of an array of arrays (milestone 4c): every element is an array of type `of`. Lengths may differ. */
export type ArraysOf = { readonly of: ArrayType };

/** The type of an array of records (#507): every element has the shape `rows`. */
export type RowsOf = { readonly rows: Shape };

/**
 * `scopeOnly`: a placeholder that only restores a block's names around a checked-but-unused expression (#324); never warned about.
 * `binder`: a name a loop's record pattern binds (#809), as `x` in `for { x } in xs` or `fold { s } = …`; an unused one is warned about as the loop's.
 */
export type LocalDefinition = { name: string; nameSpan: Span; expr: Expr; span: Span; scopeOnly?: true; binder?: 'for' | 'fold' | 'scan' };

/**
 * `fn name(params) { … }` (#275). The body is a block evaluated in its own scope: parameters, its
 * locals, and document names defined above the function, never the caller's locals.
 * `free` is every document name the body reads, directly or through functions it calls; after
 * preparation it holds only the live ones.
 */
/**
 * A type in a function's inferred signature (#316). A `var` is a type the body leaves open; the
 * same id in two places is the same type. `needs` are the fields the body reads from a value of
 * that type, so any record with at least those fields fits (open requirements, exact values).
 */
export type SigType =
  | { k: 'str' }
  | { k: 'num' }
  /** An array (#406) of elements of type `of`: numbers, records (CALC-NESTED milestone 1, #507) or arrays (milestone 4c). */
  | { k: 'arr'; of: SigType }
  | { k: 'rec'; fields: ReadonlyMap<string, SigType> }
  /** `byError`: open only because of an error in the function's body, or an empty list there (#949). */
  | { k: 'var'; id: number; needs: ReadonlyMap<string, SigType>; byError?: true };

/** A function's inferred signature (#316): checked at every call with fresh copies of its vars. */
/**
 * `elements`: no longer produced (arrays of arrays exist since CALC-NESTED milestone 4c); kept so
 * signatures stay readable. `numbers`: ids of variables passed alone to `min` or
 * `max`: a number, or an array that holds numbers.
 */
export type Signature = { params: readonly SigType[]; result: SigType; elements?: readonly number[]; numbers?: readonly number[] };

export type UserFunction = {
  name: string;
  /**
   * The authored parameters, one per argument (#842): a name, `_` for a placeholder and `{ … }` for a
   * record pattern. Hidden binder names (`#param0`, `#skip:…`; `$rate` and `@sum` in a module) never appear here.
   */
  params: readonly string[];
  /**
   * What the body reads for each argument, one per `params` entry (#842): the same as `params`, but a
   * pattern, a placeholder, and some parameters in a module, have a hidden name. Internal, for lowering and evaluation; hosts use `params`.
   */
  binders: readonly string[];
  paramSpans: readonly Span[];
  body: Expr;
  span: Span;
  free: ReadonlySet<string>;
  /** How deeply evaluating the body nests, with the functions it calls, as the evaluator counts it. */
  depth: number;
  /** The inferred signature (#316); absent only in hand-built trees, where every type is a number. */
  signature?: Signature;
  /** How many leading parameters are inputs of a local module (#611): like every input, they always have a value (#547). */
  moduleInputs?: number;
};

export type Range = { min: number; max: number };

/** The most values a finite input domain (#566) can list. */
export const MAX_DOMAIN_VALUES = 256;
/** The most values the lists inside one input's constraint (#578) can hold together. A named list counts at each use. */
export const MAX_CONSTRAINT_VALUES = 1024;

export type TextInput = {
  kind: 'input'; name: string; record?: string; default: string; text: true;
  range?: never; domain?: never; choices?: readonly string[]; constraint?: InputConstraint;
  span: Span; deps: ReadonlySet<string>;
};

/**
 * `domain` (#566): `input h = 10 in [10, 15, 20]` lists the only values the input can take, unique
 * numbers in written order. `range` is then the domain's smallest and largest value, so analyses
 * that read ranges (simplification, lengths) see its hull.
 */
export type Definition =
  | TextInput
  | { kind: 'input'; name: string; record?: string; text?: never; default: number; range?: Range; domain?: readonly number[]; span: Span; deps: ReadonlySet<string> }
  | { kind: 'value'; string?: true; name: string; expr: Expr; span: Span; deps: ReadonlySet<string> };

/**
 * Frozen, ordered and homogeneous. An omitted type denotes a numeric array (#86).
 * Only flat numeric or string arrays can use an option-selection normalizer.
 */
export type ArrayInput = {
  name: string; default: InputArray; choices?: readonly string[]; type?: ArrayType; constraint?: InputConstraint;
  range?: Range; domain?: readonly number[]; span: Span; normalize?: ArrayNormalizer;
};

/**
 * Optional host binding rule (#578). Receives a private, bounded copy of finite members.
 * A trusted rule may only reorder them or report the original index of an invalid member.
 * The rule must be pure and deterministic. Documents cannot supply code.
 */
type NormalizeMembers<T> = (items: T[]) => { index: number; message: string } | undefined;
export type ArrayNormalizer = NormalizeMembers<number> & {
  /** Opt in explicitly so existing numeric bindings never receive strings. */
  strings?: NormalizeMembers<string>;
};

/** Record input defaults have a fixed shape with finite numeric or string leaves (#578). */
export type InputArray = HostArray;
export type InputRecord = HostRecord;
export type RecordInput = { name: string; default: InputRecord; choices?: readonly InputRecord[]; shape: Shape; constraint?: InputConstraint; span: Span };
export type InputValue = string | number | InputArray | InputRecord;

/** The most members an array input's value can have (#86). */
export const MAX_ARRAY_INPUT_LENGTH = 256;
/** The most members all array inputs of one document can hold together, defaults or current values (#86). */
export const MAX_ARRAY_INPUT_TOTAL = 2000;

export type Severity = 'error' | 'warning';
export type Diagnostic = { severity: Severity; message: string; span: Span; name?: string };

/** `index` is the position in `definitions`, or -1 for a broken definition, functions (see `Program.functions`) and records (see `Program.records`). */
export type NameInfo = { kind: 'input' | 'value' | 'function' | 'record' | 'array'; span: Span; index: number };

/** Defaults in positional order for a local calculator's named call syntax. */
export type CalculatorHelper = { fn: string; inputs: readonly string[]; arity: number };
/** Numeric literals are immediate. Other defaults are shared private declarations. */
export type CalculatorLiteral = number | { key: string; declared?: FieldType };
export type Calculator = {
  declarations: ReadonlyMap<string, CalculatorLiteral>;
  helpers?: ReadonlyMap<string, CalculatorHelper>;
  target: string;
  /** Literal defaults or private document keys for reactive bindings. */
  defaults: ReadonlyMap<string, CalculatorLiteral | string>;
};
export type ModuleCalls = ReadonlyMap<string, Calculator>;

export type Program = {
  moduleCalls?: ModuleCalls;
  /** The modules and instances in order, for messages: a private name `@0:base` belongs to the first (#869). */
  modules?: readonly string[];
  /** The locale given to `parse`, for the `text` calls (#551) of expressions compiled later. */
  locale?: string;
  /** Original dependency graph, retained for restrictive host evaluation budgets. */
  source?: Program;
  /** Valid definitions, in document order (which is also a valid evaluation order). */
  definitions: readonly Definition[];
  inputs: readonly Extract<Definition, { kind: 'input'; default: number }>[];
  textInputs?: readonly TextInput[];
  /**
   * Record-valued names (#298), including nested ones (`q.state`), with their shapes. A record is
   * not a definition: each numeric field is one, named with dots (`q.state.balance`).
   */
  records?: ReadonlyMap<string, Shape>;
  /**
   * Value names whose type is unknown because they read a name with an error (#331): reading a
   * field of one reports nothing more, and evaluation gives "depends on an error in …".
   */
  untyped?: ReadonlySet<string>;
  /** Valid user functions (#275), in document order. Functions have no result of their own. */
  functions?: ReadonlyMap<string, UserFunction>;
  /**
   * Array-valued document names (#376) and their expressions. They are not definitions: each use
   * reads the array's expression; session.get evaluates a frozen ArrayResult for hosts (#406).
   */
  arrays?: ReadonlyMap<string, Expr>;
  /**
   * The document names each computed array in `arrays` reads, nested arrays and function bodies
   * expanded (#413). A session reports an array in a change set only when one of these changed.
   */
  arrayDeps?: ReadonlyMap<string, ReadonlySet<string>>;
  /** The element shape of each array name in `arrays` that holds records (#507). */
  rowShapes?: ReadonlyMap<string, Shape>;
  /** Array names whose elements are arrays (CALC-NESTED milestone 4c), with the elements' type. */
  nestedArrays?: ReadonlyMap<string, ArrayType>;
  /** Array names whose element type remains unconstrained, rather than numeric (#512). */
  emptyArrays?: ReadonlySet<string>;
  stringArrays?: ReadonlySet<string>;
  strings?: ReadonlySet<string>;
  /**
   * Array-valued inputs (#86), in document order. Each is also in `arrays` (its expression reads the
   * input's current value) and in `names` with kind `'array'`; it is never in `inputs` or `definitions`.
   */
  arrayInputs?: readonly ArrayInput[];
  /** Whole record inputs (#578). Their lowered fields are private input definitions. */
  recordInputs?: readonly RecordInput[];
  /**
   * The statements `assert …` (#553), from `assert` to the end of the expression, or of the message (#595). They are checked
   * during analysis and are never evaluated; a host can leave them out of what it ships to readers
   * (ActiveMD blanks them in the runtime's copy of the source).
   */
  assertions?: readonly Span[];
  /**
   * The names that can be, or can hold, a missing number (#547): values, record fields (`r.x`) and
   * arrays. Found before simplification, without evaluating any condition: `if 1 then 5 else none`
   * can be missing. Present only when the source mentions `none`.
   */
  optional?: ReadonlySet<string>;
  names: ReadonlyMap<string, NameInfo>;
  /** Names whose definition has an error; their value is that error. */
  broken: ReadonlyMap<string, Diagnostic>;
  diagnostics: readonly Diagnostic[];
};

/** Every name evaluates to a value, an error, or (#547) a missing number. */
export type StringResult = { kind: 'string'; value: string };
export type DisplayResult = Result | StringResult;
/**
 * A missing number (#547). `session.get` and `evaluate` give it for a name whose value is `none`; a
 * compiled expression gives it only when its host asked for it with `{ missing: true }`.
 */
export type NoneResult = { kind: 'none' };
/** The result of a scalar name: a number, a string, an error or a missing number. */
export type ScalarResult = DisplayResult | NoneResult;
export type Result =
  | { kind: 'value'; value: number }
  | { kind: 'error'; message: string; span?: Span };

/**
 * A record-valued document name, as a host sees it (R8, #333): its own fields, in written order,
 * without values, so no lazy field is evaluated. Each field is read by its dotted name. Read-only:
 * `session.get` shares one frozen entry per name (#337).
 */
export type RecordResult = { readonly kind: 'record'; readonly fields: readonly string[] };
/**
 * An array-valued document name, as a host sees it (#406): its elements, evaluated when asked for,
 * frozen. A name whose array can't be computed gets an error result instead.
 */
export type ArrayResult = { readonly kind: 'array'; readonly element: 'string'; readonly items: readonly string[] } | { readonly kind: 'array'; readonly element?: undefined; readonly items: readonly (number | null)[] } | RecordArrayResult | NestedArrayResult;
/**
 * An array of arrays (milestone 4c), as a host sees it: each element a frozen array of numbers,
 * of records (frozen plain objects) or of arrays, nested as deep as the value.
 */
export type NestedArrayResult = { readonly kind: 'array'; readonly element: 'array'; readonly items: readonly ResultArray[] };
export type HostArray = readonly string[] | readonly number[] | readonly HostRecord[] | readonly HostArray[];
/**
 * An array of records (#507), as a host sees it: every record evaluated in full, as a frozen plain
 * object of its fields in written order (a nested record is another such object).
 */
export type RecordArrayResult = { readonly kind: 'array'; readonly element: 'record'; readonly items: readonly ResultRecord[] };
/** A field is a number, a record, or (milestone 4b) a frozen array of numbers or of records. */
export type HostRecord = { readonly [field: string]: string | number | HostRecord | HostArray };
/**
 * A computed array or record as a host reads it (#547): like `HostArray` and `HostRecord`, with
 * `null` for a missing number. Input values, snapshots and defaults never hold `null`: they keep
 * the types above.
 */
export type ResultArray = readonly string[] | readonly (number | null)[] | readonly ResultRecord[] | readonly ResultArray[];
export type ResultRecord = { readonly [field: string]: string | number | null | ResultRecord | ResultArray };
/** At most this many nodes (numbers, arrays, records and fields) in one `session.get` result (#507). */
export const MAX_HOST_ITEMS = 100_000;
/** What `session.get` returns for a name: a value, a missing number, an error, a record or an array. */
export type NameResult = ScalarResult | RecordResult | ArrayResult;

export type Limits = {
  maxSourceLength: number;
  maxDefinitions: number;
  maxSteps: number;
  maxDepth: number;
  /** Steps of one page's work together (#661), counted by `withinPage`. Without it, ten times `maxSteps`, and at least 10,000,000. */
  maxPageSteps?: number;
};

export const DEFAULT_LIMITS: Limits = {
  maxSourceLength: 64 * 1024,
  maxDefinitions: 2000,
  maxSteps: 1_000_000,
  maxDepth: 200,
};

export const MAX_STRING_BYTES = 4096;
/** The most characters (Unicode scalar values) in an assertion's message, `assert expr, "message"` (#595). */
export const MAX_ASSERT_MESSAGE = 300;
export const MAX_STRING_RESULT_BYTES = 256 * 1024;
/** Decoded Unicode scalar values, without a DOM or Node dependency. */
export function utf8Bytes(value: string): number {
  let bytes = 0;
  for (const ch of value) {
    const cp = ch.codePointAt(0)!;
    bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
  }
  return bytes;
}
