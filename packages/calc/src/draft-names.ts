import type { Diagnostic, NameInfo, Span } from './types.js';

/** The names of a program that is being made, in document order. A name with an error exists too, with the error that its uses give. */
export type DraftNames = {
  readonly names: ReadonlyMap<string, NameInfo>;
  readonly broken: ReadonlyMap<string, Diagnostic>;
  /** `index`: the position of its definition, for a name that has one. */
  add(name: string, kind: NameInfo['kind'], span: Span, index?: number): void;
  /** The first of `problems` is the error of `name` and of its `parts`. */
  addBroken(name: string, kind: NameInfo['kind'], span: Span, problems: readonly Diagnostic[], parts?: Iterable<readonly [string, NameInfo['kind']]>): void;
};

export function createDraftNames(): DraftNames {
  const names = new Map<string, NameInfo>();
  const broken = new Map<string, Diagnostic>();
  const add: DraftNames['add'] = (name, kind, span, index = -1) => { names.set(name, { kind, span, index }); };
  return {
    names, broken, add,
    addBroken(name, kind, span, problems, parts = []) {
      const error = { ...problems[0]!, name };
      for (const [part, partKind] of [[name, kind] as const, ...parts]) {
        add(part, partKind, span);
        broken.set(part, error);
      }
    },
  };
}
