// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Control } from '../src/control-kinds.js';
import { listenEdits } from '../src/edit-events.js';

const control = (html: string): Control => {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.firstElementChild as Control;
};
const fire = (el: Element, type: string) => el.dispatchEvent(new Event(type, { bubbles: true }));
const EVENTS = ['input', 'change'];
const RADIO = '<fieldset class="active-input-radio"><input type="radio" value="1"><input type="radio" value="2"></fieldset>';

describe('the event that is an edit', () => {
  for (const [what, html, text, event] of [
    ['a number box', '<input type="number">', false, 'input'],
    ['a formatted box', '<input type="text">', false, 'input'],
    ['a slider', '<input type="range">', false, 'input'],
    ['a checkbox', '<input type="checkbox">', false, 'change'],
    ['a list of numbers', '<select><option>1</option></select>', false, 'change'],
    ['a list of texts', '<select><option>a</option></select>', true, 'change'],
    ['radio buttons', RADIO, false, 'change'],
    ['radio buttons with texts', RADIO, true, 'change'],
    ['a text field', '<input type="text">', true, 'input'],
  ] as const) it(`is ${event} for ${what}, until the end`, () => {
    const input = control(html);
    let edits = 0;
    const events = listenEdits(input, text, () => { edits++; });
    const heard = EVENTS.filter(type => { const before = edits; fire(input, type); return edits > before; });
    expect(heard).toEqual([event]);
    input.disabled = true;
    fire(input, event);
    expect(edits).toBe(1);
    input.disabled = false;
    events.destroy();
    for (const type of EVENTS) fire(input, type);
    expect(edits).toBe(1);
  });
});

it('hears a radio button inside its group', () => {
  const group = control(RADIO);
  let edits = 0;
  listenEdits(group, false, () => { edits++; });
  fire(group.querySelector('input')!, 'change');
  expect(edits).toBe(1);
});

it('has a composition to forget only for typed text', () => {
  const field = control('<input type="text">') as HTMLInputElement;
  const edits: string[] = [];
  const { clear } = listenEdits(field, true, () => { edits.push(field.value); });
  fire(field, 'compositionstart');
  field.value = 'x';
  fire(field, 'input');
  expect(edits).toEqual([]);
  clear!();
  fire(field, 'input');
  expect(edits).toEqual(['x']);
  for (const [html, text] of [['<input type="text">', false], ['<select></select>', true], [RADIO, true]] as const)
    expect(listenEdits(control(html), text, () => {}).clear).toBeUndefined();
});
