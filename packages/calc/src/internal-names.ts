import type { Expr } from './types.js';

/**
 * Names that the parser makes and no author can write, and how messages show them. Programs and hosts use them as
 * keys, so they stay as they are; whatever turns a name into text goes through `shownName` or `calleeName`.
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
 * A name as its author wrote it. The private names of modules (#611) lose their prefix: `@0:rate` of a library, `$rate`
 * in a calculator's helper, `loan::rate` of a helper, a default or a binding, and `@sum`, a helper's parameter.
 * Undefined for a name that the author never wrote.
 */
export function authored(name: string): string | undefined {
  if (name.startsWith(UNREAD) || name === '@overrides') return undefined;
  return name.replace(/^.*::/, '').replace(/^@(\d+:)?/, '').replace(/^\$/, '');
}

/** A name, or the dotted name of a record's field, for a message: as its author wrote it, and `{ … }` for the value that a record pattern takes apart. */
export const shownName = (name: string): string => authored(name) ?? (isPlaceholder(name) ? PLACEHOLDER : '{ … }');

/** The function of a call, for a message: `order.fee` as the document calls the helper that the module itself calls `fee`. */
export const calleeName = (e: Extract<Expr, { kind: 'call' }>): string => e.authored?.name ?? shownName(e.fn);
