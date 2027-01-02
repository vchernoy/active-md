import { SHAPE_ARGS } from './visuals.js';

/** The names that an author can use, by the form of the directive: `:name`, `::name` and `:::name`. */
export const TEXT_NAMES: ReadonlySet<string> = new Set(['input', 'edit', 'slider', 'checkbox', 'value', 'mark', 'answer', 'meter']);
export const LEAF_NAMES: ReadonlySet<string> = new Set([
  'edit', 'slider', 'checkbox', 'meter', 'grid', 'button', 'option', 'choice', 'quiz-submit',
  'slice', 'bar', 'segment', 'col', 'series', 'point', 'range', 'node', 'edge',
  ...Object.keys(SHAPE_ARGS),
]);
export const CONTAINER_NAMES: ReadonlySet<string> = new Set([
  'when', 'pie', 'bars', 'table', 'line', 'flow', 'numberline',
  'checkboxes', 'controls', 'checkbox', 'select', 'radio', 'details', 'answer', 'question',
  'note', 'tip', 'warning', 'danger', 'important', 'exercise',
]);

const ALL_NAMES = new Set([...TEXT_NAMES, ...LEAF_NAMES, ...CONTAINER_NAMES]);

/** Whether a directive has this name in any form, in upper or lower case. */
export const isKnownName = (name: string): boolean => ALL_NAMES.has(name.toLowerCase());
