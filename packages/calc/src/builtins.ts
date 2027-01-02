import { seededDraw, seededInteger } from './seeded.js';

/** Built-in functions of v0. All are pure and total over finite numbers, or report an error. */
export type Builtin = { min: number; max: number; fn: (args: number[]) => number | string };

const check = (x: number): number | string => Number.isFinite(x) ? x : 'result is not a finite number';

const REGISTRY: Record<string, Builtin> = {
  rand: { min: 1, max: 2, fn: ([seed, draw = 0]) => {
    const value = seededDraw(seed!, draw);
    return typeof value === 'string' ? `rand: ${value}` : value;
  } },
  randInt: { min: 3, max: 4, fn: ([seed, min, max, draw = 0]) => {
    const value = seededInteger(seed!, min!, max!, draw);
    return typeof value === 'string' ? `randInt: ${value}` : value;
  } },
  ln: { min: 1, max: 1, fn: ([x]) => x! <= 0 ? 'ln: argument must be positive' : Math.log(x!) },
  log: { min: 1, max: 2, fn: ([x, base]) => {
    if (x! <= 0) return 'log: argument must be positive';
    if (base !== undefined && (base <= 0 || base === 1)) return 'log: base must be positive and different from 1';
    return base === undefined ? Math.log10(x!) : check(Math.log(x!) / Math.log(base));
  } },
  exp: { min: 1, max: 1, fn: ([x]) => check(Math.exp(x!)) },
  sin: { min: 1, max: 1, fn: ([x]) => Math.sin(x!) },
  cos: { min: 1, max: 1, fn: ([x]) => Math.cos(x!) },
  tan: { min: 1, max: 1, fn: ([x]) => check(Math.tan(x!)) },
  asin: { min: 1, max: 1, fn: ([x]) => Math.abs(x!) > 1 ? 'asin: argument must be between -1 and 1' : Math.asin(x!) },
  acos: { min: 1, max: 1, fn: ([x]) => Math.abs(x!) > 1 ? 'acos: argument must be between -1 and 1' : Math.acos(x!) },
  atan: { min: 1, max: 1, fn: ([x]) => Math.atan(x!) },
  atan2: { min: 2, max: 2, fn: ([y, x]) => Math.atan2(y!, x!) },
  deg: { min: 1, max: 1, fn: ([x]) => check(x! * (180 / Math.PI)) },
  rad: { min: 1, max: 1, fn: ([x]) => x! * (Math.PI / 180) },
  even: { min: 1, max: 1, fn: ([x]) => Number(Math.abs(Math.round(x!)) % 2 === 0) },
  odd: { min: 1, max: 1, fn: ([x]) => Number(Math.abs(Math.round(x!)) % 2 === 1) },
  round: { min: 1, max: 2, fn: ([x, d = 0]) => {
    if (!Number.isInteger(d) || d! < 0 || d! > 15) return 'round: digits must be a whole number from 0 to 15';
    const f = 10 ** d!;
    return check(Math.round(x! * f) / f);
  } },
  floor: { min: 1, max: 1, fn: ([x]) => Math.floor(x!) },
  ceil: { min: 1, max: 1, fn: ([x]) => Math.ceil(x!) },
  abs: { min: 1, max: 1, fn: ([x]) => Math.abs(x!) },
  sqrt: { min: 1, max: 1, fn: ([x]) => x! < 0 ? 'sqrt of a negative number' : Math.sqrt(x!) },
  min: { min: 1, max: Infinity, fn: args => Math.min(...args) },
  max: { min: 1, max: Infinity, fn: args => Math.max(...args) },
};

/** Built-ins by name, with no inherited properties ("toString", "constructor" are not built-ins). */
export const BUILTINS: Readonly<Record<string, Builtin>> = Object.freeze(Object.assign(Object.create(null) as Record<string, Builtin>, REGISTRY));

/** Look up a built-in by its own name only. */
export function builtin(name: string): Builtin | undefined {
  return Object.hasOwn(BUILTINS, name) ? BUILTINS[name] : undefined;
}

/**
 * Functions over arrays (#376). They are apart from BUILTINS so their names stay usable for values
 * (`range = 5`, `sum = a + b`); only a call means the function. `range` makes an array, the others
 * take one. `isNone` (#547), `text` and `join` (#551) are here for the same reason, though none takes an
 * array: a document's own value or function of that name keeps working. `max`: the most arguments, when it isn't `args`.
 */
export type ArrayFunction = { args: number; max?: number };
export const ARRAY_FUNCTIONS: Readonly<Record<string, ArrayFunction>> = Object.freeze(Object.assign(Object.create(null) as Record<string, ArrayFunction>, {
  sum: { args: 1 }, len: { args: 1 }, mean: { args: 1 }, all: { args: 1 }, any: { args: 1 }, range: { args: 2 }, isNone: { args: 1 }, text: { args: 2 }, join: { args: 2, max: 8 },
}));
export function arrayFunction(name: string): ArrayFunction | undefined {
  return Object.hasOwn(ARRAY_FUNCTIONS, name) ? ARRAY_FUNCTIONS[name] : undefined;
}
/** Whether `name` is a built-in of either kind. A call of anything else that has no definition is an error. */
export const isBuiltin = (name: string): boolean => builtin(name) !== undefined || arrayFunction(name) !== undefined;
/** Whether an array function takes `count` arguments. */
export const takes = (f: ArrayFunction, count: number): boolean => count >= f.args && count <= (f.max ?? f.args);
/** The message for a call with a wrong number of arguments. */
export function wrongCount(name: string, f: ArrayFunction, count: number): string {
  if (name === 'text' && count === 1) return 'text needs a format after the number: text(x, "plain") for a year, or "int", "fixed:2", "percent:1", "auto"';
  return `${name} takes ${f.args}${f.max ? ` to ${f.max}` : ''} argument${f.args === 1 ? '' : 's'}, got ${count}`;
}
/** Functions of that list that read no array: a module can have their names, and each has its own cost. */
export const readsNoArray = (name: string): boolean => name === 'isNone' || name === 'text' || name === 'join';
/**
 * Whether a module instance or calculator can have the name of an array function. `all` and `any` (#699) came
 * after documents could use those names, and a module's own function of a name wins over the built-in.
 */
export const allowsModuleName = (name: string): boolean => readsNoArray(name) || name === 'all' || name === 'any';
/** The most elements an array can have (DESIGN §4.8). */
export const MAX_ARRAY_LENGTH = 10_000;

export const RESERVED = new Set(['input', 'in', 'if', 'then', 'else', 'and', 'or', 'not', 'fn', 'with', 'new', 'cond', 'true', 'false', 'nil', 'none', 'missing', 'end', 'def', 'for', 'do', 'const']);

/** Constants are fallback names; ordinary document definitions take precedence. */
export function constant(name: string): number | undefined {
  return name === 'pi' ? Math.PI : name === 'e' ? Math.E : undefined;
}
