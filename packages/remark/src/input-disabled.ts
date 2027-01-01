import type { Directive, Session } from './directive-context.js';
import type { WhenCheck } from './when-check.js';

/** disabled= of a control. `locked`: a reader can't use the control now. `problem`: why the condition has no value, which locks it too. */
export type DisabledCondition = { expression: string; locked: boolean; problem?: string };

const MAX_DISABLED_CONDITIONS = 256;

/** Reads the disabled conditions of one document, and keeps them for the search for dead ends after the walk (control-gates.ts). */
export function createDisabledConditions(session: Pick<Session, 'compile'>) {
  const checks = new Map<Directive, WhenCheck>();
  return {
    /** The condition of a control of `name`, or a message; undefined if it has none. In a hidden branch it isn't evaluated, and the control is locked. */
    read(node: Directive, name: string, shown: boolean): DisabledCondition | string | undefined {
      const raw = node.attributes?.disabled;
      if (raw === undefined) return undefined;
      if (node.name === 'input') return 'disabled needs :edit or :slider';
      const expression = raw?.trim() ?? '';
      if (!expression) return 'disabled needs a numeric condition';
      if (checks.size >= MAX_DISABLED_CONDITIONS) return `too many disabled conditions (limit ${MAX_DISABLED_CONDITIONS})`;
      const compiled = session.compile(expression, 'disabled');
      const error = compiled.diagnostics.find(d => d.severity === 'error');
      if (error) return `disabled: ${error.message}`;
      checks.set(node, { expression, disabledInput: name, deps: compiled.deps });
      if (!shown) return { expression, locked: true };
      const result = compiled.evaluate();
      return result.kind === 'error' ? { expression, locked: true, problem: `disabled: ${result.message}` } : { expression, locked: result.value !== 0 };
    },
    /** The condition of a control that has one. */
    checkOf: (node: Directive): WhenCheck | undefined => checks.get(node),
  };
}
export type DisabledConditions = ReturnType<typeof createDisabledConditions>;
