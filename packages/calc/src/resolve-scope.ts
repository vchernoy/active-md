import { constant } from './builtins.js';
import { isShape, type Type } from './shapes.js';
import type { ArrayCell, Span } from './types.js';

/** Document names as the resolver sees them: a type, or undefined when the name isn't defined (yet). */
export type DocTypes = (name: string) => Type | undefined;

/** What an expression can read besides its own locals. */
export type ScopeOptions = {
  /** The document name being defined. */
  current?: string;
  /** The expression of each array-valued document name (#376); a use reads it in place. */
  arrays?: (name: string) => ArrayCell | undefined;
  /**
   * Names bound to a value at run time rather than to document names, such as `row` in a
   * generated table (#365). A record-typed one stays a run-time record value: its fields are read
   * with run-time field accesses, never flattened to document names. Block locals shadow them.
   */
  scoped?: ReadonlyMap<string, Type>;
  /** The lengths of the document arrays known from their text. */
  lengths?: (name: string) => number | undefined;
};

/** What a name means where it is read. `value`: it is bound at run time, by a loop or the host, so a record there is never flattened to names. */
export type Read = { type: Type; from: 'document' | 'block' | 'value' };
/** A reference to a local of a block before its definition; an error if that local is a record. */
export type EarlyRead = { name: string; span: Span; self: boolean; call?: boolean };

/** The locals of one block, defined or not yet (rules 5 and 6 of CALC-BLOCKS). */
type BlockScope = {
  /** The local whose definition is being resolved; undefined for the block's result. */
  defining(name: string | undefined): void;
  define(name: string, type: Type): void;
  /** The type of a local defined so far. */
  type(name: string): Type | undefined;
  readonly earlyReads: readonly EarlyRead[];
};

/** The names an expression can read, and the locals that hide them. */
export type Scope = {
  /** The type of a document name, whatever hides it. */
  document: DocTypes;
  readonly arrays: ScopeOptions['arrays'];
  read(name: string, span: Span): Read;
  /** Whether a call of `name` finds a record instead of a function. Like `read`, it records a call before the local is defined as an early read. */
  hidesFunction(name: string, span: Span): boolean;
  /** Whether `name` is a local, or a name the host binds. */
  isLocal(name: string): boolean;
  /** Whether the expression being resolved stands inside a block or a loop. */
  hasLocals(): boolean;
  /** The length of the document array `name`, when its text gives it: a local that hides the array is not that array. */
  length(name: string): number | undefined;
  /** Bind names to run-time values (the element and the state of a loop, #507) until `leave`. */
  enterValues(types: ReadonlyMap<string, Type>): void;
  /** Open a block that defines `names`, until `leave`. */
  enterBlock(names: ReadonlyMap<string, Span>): BlockScope;
  leave(): void;
  /** Call the result to forget the early reads recorded after this moment, in the blocks open now. */
  markEarlyReads(): () => void;
  /** Where the expression first read the document name it defines. */
  selfRead(): Span | undefined;
};

type Layer = {
  vars: ReadonlyMap<string, Type>;
  /** For a block: its locals, and the early reads of them. */
  block?: { declared: ReadonlyMap<string, Span>; early: EarlyRead[]; current?: string | undefined };
};

export function createScope(document: DocTypes, { current, arrays, scoped, lengths }: ScopeOptions = {}): Scope {
  const layers: Layer[] = [];
  let selfRead: Span | undefined;
  /** The innermost layer that has `name`, defined or not. */
  const find = (name: string): Layer | undefined => {
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i]!;
      if (layer.vars.has(name) || layer.block?.declared.has(name)) return layer;
    }
    return undefined;
  };
  return {
    document, arrays,
    read: (name, span) => {
      const layer = find(name);
      if (layer) {
        const type = layer.vars.get(name);
        if (type !== undefined) return { type, from: layer.block ? 'block' : 'value' };
        const { early, current: self } = layer.block!;
        early.push({ name, span, self: self === name });
        return { type: 'unknown', from: 'block' };
      }
      const bound = scoped?.get(name);
      if (bound !== undefined) return { type: bound, from: 'value' };
      if (name === current) { selfRead ??= span; return { type: 'unknown', from: 'document' }; }
      // A built-in constant (pi, e) is a number unless a document name shadows it.
      return { type: document(name) ?? (constant(name) !== undefined ? 'number' : 'unknown'), from: 'document' };
    },
    hidesFunction: (name, span) => {
      const layer = find(name);
      if (!layer) return false;
      const type = layer.vars.get(name);
      if (type === undefined) layer.block!.early.push({ name, span, self: false, call: true });
      return type !== undefined && isShape(type);
    },
    isLocal: name => !!scoped?.has(name) || !!find(name),
    hasLocals: () => layers.length > 0,
    length: name => (find(name) ? undefined : lengths?.(name)),
    enterValues: vars => { layers.push({ vars }); },
    enterBlock: declared => {
      const vars = new Map<string, Type>();
      const block: NonNullable<Layer['block']> = { declared, early: [] };
      layers.push({ vars, block });
      return {
        defining: name => { block.current = name; },
        define: (name, type) => { vars.set(name, type); },
        type: name => vars.get(name),
        earlyReads: block.early,
      };
    },
    leave: () => { layers.pop(); },
    markEarlyReads: () => {
      const marks = layers.map(layer => layer.block?.early.length ?? 0);
      return () => layers.forEach((layer, i) => { if (layer.block) layer.block.early.length = marks[i]!; });
    },
    selfRead: () => selfRead,
  };
}
