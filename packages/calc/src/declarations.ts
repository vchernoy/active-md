/** The names a document has defined so far, and which of them are modules (#611): what reading a statement needs to know of the ones above it. */
import { arrayFunction } from './builtins.js';
import type { Calculator, ModuleCalls } from './types.js';

export type Declarations = {
  /** Every name defined so far, also by a statement with an error. */
  readonly names: ReadonlySet<string>;
  /** The modules that take inputs, and the instances that bind them, by the name that calls them. */
  readonly calculators: ModuleCalls;
  /** The modules and instances, in order. */
  readonly modules: readonly string[];
  readonly moduleCount: number;
  isModule(name: string): boolean;
  /** True when a function of the document has the name of the array built-in `name`, and so takes its place. */
  isShadowed(name: string): boolean;
  /** `isFunction`: the statement that defines `name` is a `fn`. */
  declare(name: string, isFunction: boolean): void;
  declareModule(name: string, calculator?: Calculator): void;
};

export function createDeclarations(): Declarations {
  const names = new Set<string>();
  const modules = new Set<string>();
  const shadowed = new Set<string>();
  const calculators = new Map<string, Calculator>();
  return {
    names,
    calculators,
    get modules() { return [...modules]; },
    get moduleCount() { return modules.size; },
    isModule: name => modules.has(name),
    isShadowed: name => shadowed.has(name),
    declare(name, isFunction) {
      names.add(name);
      if (isFunction && arrayFunction(name)) shadowed.add(name);
    },
    declareModule(name, calculator) {
      names.add(name);
      modules.add(name);
      if (calculator) calculators.set(name, calculator);
    },
  };
}
