import { formatDomain, suggestion, type Program } from '@vchernoy/calc';
import type { Directive } from './directive-context.js';

export type ControlAttributes = NonNullable<Directive['attributes']>;
export type NumberInput = Program['inputs'][number];
export type Widget = 'number' | 'slider';

/** Why no box or slider can edit `name`, which is neither a number nor a string input. */
export function noInputMessage(name: string, { program, arrayInputNames, controlInputs }: {
  program: Pick<Program, 'names'>;
  arrayInputNames: ReadonlySet<string>;
  /** The inputs that one box or slider can hold, for the hint. */
  controlInputs: ReadonlySet<string>;
}): string {
  if (arrayInputNames.has(name)) return `"${name}" is an array input; this control edits one number, so use :::checkbox`;
  if (program.names.has(name)) return `"${name}" is not an input, so it can't have a control`;
  return `unknown input "${name}"${suggestion(name, controlInputs)}`;
}

/** The widget that edits a number input, or why it can't have one. `directive`: edit, slider or the older input, whose widget= can say anything. */
export function readWidget(raw: string | null | undefined, directive: string, input: Pick<NumberInput, 'name' | 'domain'>): Widget | { problem: string } {
  const widget = raw ?? 'number';
  if (widget !== 'number' && widget !== 'slider') return { problem: `unknown widget "${widget}" (use number or slider)` };
  // A box or slider would offer values between the listed ones (#566).
  if (input.domain) return { problem: `${input.name} takes only the values ${formatDomain(input.domain)}; bind it with :::radio or :::select, not :${directive}` };
  return widget;
}
