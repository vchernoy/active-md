import type { InputValue } from '@vchernoy/calc';
import { oneLine, QUIZ, type Page, type PageReading } from './page-reading';

type Control = HTMLInputElement | HTMLSelectElement | HTMLFieldSetElement;

/**
 * Every input with its exact value, its label and, for a changed one, its default. An input that can give a quiz answer
 * away stays out: one of the `hidden` names, and in a document with a quiz every input without a control outside it.
 */
export function inputLines(doc: HTMLElement, { session, program }: Page, { isVisible }: Pick<PageReading, 'isVisible'>,
  { hasQuiz, hidden }: { hasQuiz: boolean; hidden: ReadonlySet<string> | undefined }): string[] {
  const controls = [...doc.querySelectorAll<Control>(':is(input, select, fieldset)[data-active-input]')].filter(el => !el.closest(QUIZ));
  return [...session.allInputValues()].flatMap(([name, value]) => {
    // An input can have several controls; the ones the reader sees name it best.
    const own = controls.filter(el => el.dataset.activeInput === name).sort((a, b) => Number(isVisible(b)) - Number(isVisible(a)));
    // An input set only inside a quiz, or read by it without a control, can give an answer away.
    if (hidden?.has(name) || (hasQuiz && !own.length)) return [];
    return [inputLine(name, value, defaultOf(program, name), own)];
  });
}

function defaultOf(program: Page['program'], name: string): InputValue | undefined {
  return [...program.inputs, ...(program.textInputs ?? []), ...(program.arrayInputs ?? []), ...(program.recordInputs ?? [])]
    .find(input => input.name === name)?.default;
}

/** An exact value as Calc writes it: 6.5, "text", [1, 2], {years: 30}. */
function literal(value: InputValue): string {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(item => literal(item as InputValue)).join(', ')}]`;
  return `{${Object.entries(value).map(([key, item]) => `${key}: ${literal(item as InputValue)}`).join(', ')}}`;
}

function inputLine(name: string, value: InputValue, authored: InputValue | undefined, controls: readonly Control[]): string {
  const now = literal(value);
  const before = authored === undefined ? now : literal(authored);
  const notes = [labelOf(controls, name, now), now === before ? '' : `default ${before}`].filter(Boolean);
  return `${name} = ${now}${notes.length ? `   (${notes.join('; ')})` : ''}`;
}

const textOf = (el: Element | null | undefined) => oneLine(el?.textContent ?? '');
const isToggle = (control: Control) => control.closest('label')?.classList.contains('active-toggle') ?? false;

/** An input's label with its units, and the label of the choice the reader made: "Plan: Premium". */
function labelOf(controls: readonly Control[], name: string, now: string): string {
  const first = (read: (control: Control) => string) => {
    for (const control of controls) { const text = read(control); if (text) return text; }
    return '';
  };
  const title = first(control => titleOf(control, name));
  const units = first(unitsOf);
  const label = [title, units].filter(Boolean).join(', ');
  const choice = first(choiceOf);
  if (!choice || choice === now) return label;
  return label ? `${label}: ${choice}` : choice;
}

/** A control without a label shows the input's name, which says nothing new. */
function titleOf(control: Control, name: string): string {
  const wrapper = control.closest('label');
  const label = textOf(control.querySelector(':scope > legend')) || textOf(wrapper?.querySelector('.active-input-label'))
    || oneLine(control.getAttribute('aria-label') ?? '') || (isToggle(control) ? textOf(wrapper) : '');
  return label === name ? '' : label;
}

const unitsOf = (control: Control) =>
  [...(control.closest('label')?.querySelectorAll('.active-edit-prefix, .active-edit-suffix') ?? [])].map(textOf).filter(Boolean).join(' ');

function choiceOf(control: Control): string {
  if (isToggle(control)) return (control as HTMLInputElement).checked ? 'on' : 'off';
  if (control.tagName === 'SELECT') return [...(control as HTMLSelectElement).selectedOptions].map(textOf).join(', ');
  if (control.tagName === 'FIELDSET') return [...control.querySelectorAll<HTMLInputElement>('label > input')].filter(option => option.checked).map(option => textOf(option.parentElement)).join(', ');
  return '';
}
