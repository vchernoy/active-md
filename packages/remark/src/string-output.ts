import { MAX_STRING_RESULT_BYTES, utf8Bytes, type DisplayResult, type ScalarResult } from '@vchernoy/calc';

export const STRING_OUTPUT_LIMIT = 'document exceeds 256 KiB of Calc text';

/** Bound retained Calc text across the document, including repeats. Each live view replaces
 * its previous contribution. Numeric values, error messages and author prose are separate. */
export class StringOutput {
  private used = 0;
  private readonly sizes = new WeakMap<object, number>();

  get retainedBytes(): number { return this.used; }

  release(view: object): void {
    this.used -= this.sizes.get(view) ?? 0;
    this.sizes.delete(view);
  }

  /** `copies`: how many times the page repeats the text, when other text is built from it (a stacked chart's segment names). */
  accept(result: DisplayResult, view?: object, copies?: number): DisplayResult;
  accept(result: ScalarResult, view?: object, copies?: number): ScalarResult;
  accept(result: ScalarResult, view?: object, copies = 1): ScalarResult {
    if (result.kind !== 'string') return result;
    // HTML parsing normalises line endings and cannot represent a literal NUL.
    const value = result.value.replace(/\r\n?/g, '\n').replace(/\0/g, '\ufffd');
    const bytes = utf8Bytes(value) * copies;
    if (this.used + bytes > MAX_STRING_RESULT_BYTES) return { kind: 'error', message: STRING_OUTPUT_LIMIT };
    this.used += bytes;
    if (view) this.sizes.set(view, (this.sizes.get(view) ?? 0) + bytes);
    return { kind: 'string', value };
  }
}
