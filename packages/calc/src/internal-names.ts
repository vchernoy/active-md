import type { Expr } from './types.js';

/**
 * Names that the parser makes and no author can write, and how messages show them. Programs and hosts use them as
 * keys, so they stay as they are; whatever turns a name into text goes through a function of this module.
 */

/** Prefix of hidden names, which stand for no name of the author: a literal's unread fields, kept for checking (#298), a record pattern's value, a placeholder. */
export const UNREAD = '#';

/**
 * `_` (#818) stands where the rules need a name and binds nothing: "a value is here, I don't use it".
 * Each one becomes its own hidden name, so it never collides and is never warned about; messages show it as written.
 */
export const PLACEHOLDER = '_';
export const placeholder = (at: { block: string; start: number }): string => `${UNREAD}skip:${at.block}:${at.start}`;
/** True for a placeholder's hidden name. */
export const isPlaceholder = (name: string): boolean => name.startsWith(`${UNREAD}skip:`);

/**
 * A name as the text around it writes it. In a module's own text (#611) its private names have no prefix: `@0:rate` of a
 * library, `$rate` of a calculator with helpers, and `@sum`, a helper's parameter. Other text reads the inputs of an
 * instance (`cheap::rate`) and the defaults of a module (`loan::default::rate`), and can have a `rate` of its own, so
 * these are `cheap.rate` and `loan.rate`. Undefined for a name that nobody wrote.
 */
export function authored(name: string): string | undefined {
  if (name.startsWith(UNREAD) || name === '@overrides') return undefined;
  return name.replace(/^(@(\d+:)?|\$)/, '').replace(/::(default::)?/, '.');
}

/** A name, or the dotted name of a record's field, for a message beside the text that it is about: `{ … }` is the value that a record pattern takes apart. */
export const shownName = (name: string): string => authored(name) ?? (isPlaceholder(name) ? PLACEHOLDER : '{ … }');

/**
 * A name for a message that can stand anywhere: an error travels to what reads the name, and the document can have a
 * healthy `base` beside the `base` of a library, which is then `rates.base`. `modules`: every module of the document in
 * order; the number in a library's private name is the place of its module. `beside`: a name that the text at the message
 * reads; if it is private to the same module, `base` is enough there.
 */
export function fullName(name: string, modules: readonly string[] = [], beside = ''): string {
  const own = /^@(\d+):/.exec(name), module = own && modules[Number(own[1])];
  return module && !beside.startsWith(own[0]) ? `${module}.${shownName(name)}` : shownName(name);
}

/** A name for a message that is about it alone, such as an unused parameter of a function: a helper (`loan::fee`) is `fee`, and a binding (`cheap::rate`) is `rate`. */
export const ownName = (name: string): string => shownName(name.replace(/^.*::/, ''));

/** The function of a call, for a message: `cheap.fee` as the document calls the helper that the module itself calls `fee`. */
export const calleeName = (e: Extract<Expr, { kind: 'call' }>): string => e.authored?.name ?? ownName(e.fn);

/** The function of a call as it was written: an instance of a module by its own name. */
export const callName = (e: Extract<Expr, { kind: 'call' }>): string =>
  (!e.authored && e.qualifier && !e.fn.startsWith(`${e.qualifier}.`) ? e.qualifier : calleeName(e));
