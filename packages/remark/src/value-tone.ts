import type { Tone } from './cell-tone.js';
import type { LiveAttrFn } from './directive-context.js';
import type { ValueAttributes } from './value-check.js';

export type ValueToneContext = {
  /** In a hidden block a condition is compiled, but not evaluated, and nothing is reported. */
  shown: boolean;
  liveAttribute: LiveAttrFn;
  /** Called with each problem as it is found. */
  fail: (message: string) => void;
};

/**
 * The tone (#170) that good= and bad= give to a value now; bad wins. Both are checked, and a problem in either gives no
 * tone, as in the runtime.
 */
export function readValueTone(attrs: ValueAttributes, { shown, liveAttribute, fail }: ValueToneContext): Tone | undefined {
  const met: Tone[] = [];
  let failed = false;
  for (const tone of ['bad', 'good'] as const) {
    if (attrs[tone] === undefined) continue;
    const condition = liveAttribute(attrs[tone], `value ${tone}`);
    if (!shown) continue;
    const holds = isMet(condition, tone);
    if (holds === true) met.push(tone);
    if (typeof holds !== 'string') continue;
    failed = true;
    fail(holds);
  }
  return failed ? undefined : met[0];
}

/** Whether a condition holds now, or the problem with it. */
function isMet(condition: ReturnType<LiveAttrFn>, tone: Tone): boolean | string {
  if (typeof condition === 'string') return condition;
  const result = condition.evaluate();
  return result.kind === 'error' ? `value ${tone}: ${result.message}` : result.value !== 0;
}
