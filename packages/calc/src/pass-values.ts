import { ArrayReuse } from './array-reuse.js';
import type { DocumentArrayStore } from './document-array-store.js';
import type { EvalError } from './evaluation-error.js';
import type { Expr } from './types.js';
import type { Value } from './values.js';

/**
 * What one evaluation pass has worked out in document scope, where a name has the same value wherever it is read, so
 * that none of it is evaluated twice. The evaluations that share a `Budget` are one pass.
 */
export class PassValues {
  /**
   * Calls at document level (#351). The live fields of one record-valued definition share one prepared call node, so
   * the call runs once and its lazy record serves every field.
   */
  readonly calls = new WeakMap<Expr, Value>();
  /** Record-valued folds (#482), by the key that the reads of one fold share: a document record's fields each read the same fold. */
  readonly loops = new WeakMap<object, Value>();
  /** Document arrays (#376), by name: each reads only document names. */
  readonly arrays = new Map<string, Value>();
  /**
   * Document arrays that failed while metadata was read, by name, with their error and the nesting they were read at (#673).
   * Many inputs can read one array, and a long chain of arrays past the nesting limit takes hundreds of steps to fail.
   */
  readonly failedArrays?: Map<string, { error: EvalError; depth: number }>;
  /** The pass's use of its session's arrays, when it may use them (#481). */
  readonly reuse?: ArrayReuse;

  constructor(metadata: boolean, store: DocumentArrayStore | undefined) {
    if (metadata) this.failedArrays = new Map();
    if (store) this.reuse = new ArrayReuse(store, this.arrays);
  }

  /** Remembers the value of a call at document level, and gives it back. */
  call(expr: Expr, value: Value): Value { this.calls.set(expr, value); return value; }
  /** Remembers the value of a document array, and gives it back. */
  array(name: string, value: Value): Value { this.arrays.set(name, value); return value; }
}
