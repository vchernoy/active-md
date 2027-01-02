// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { Control } from '../src/control-kinds.js';
import { showRefusal } from '../src/refused-edit.js';

/** Refuse what the control shows; the sync only writes down which input it was asked to show. */
function refuse(html: string, problem: string, { reader = true, text = false } = {}) {
  const host = document.createElement('div');
  host.innerHTML = html;
  const input = host.firstElementChild as Control;
  const message = document.createElement('span');
  const shown: string[] = [];
  showRefusal(input, problem, reader, { name: 'x', text, sync: { show: (name, except) => { shown.push(except ? `${name} elsewhere` : name); } }, message });
  return { shown, message: message.textContent, invalid: input.getAttribute('aria-invalid'), title: input.title, validity: input.validationMessage };
}
const RADIO = '<fieldset class="active-input-radio"><input type="radio" value="1"></fieldset>';
const withAction = (html: string) => html.replace(/^<\w+/, '$& data-active-apply="{x: event.value}"');
const kept = (reason: string) => ({ shown: [], message: `${reason}. Results use the last accepted value.`, invalid: 'true', title: reason, validity: reason });

it('keeps what the reader entered, marks it and says why', () => {
  for (const html of ['<input type="number">', '<input type="text">', '<input type="range">', '<input type="checkbox">', '<select></select>'])
    expect(refuse(html, 'too large'), html).toEqual(kept('too large'));
  // An action that refuses a typed number keeps it too: the reader may still be typing.
  expect(refuse(withAction('<input type="number">'), 'too large')).toEqual(kept('too large'));
  expect(refuse(withAction('<input type="text">'), 'too large')).toEqual(kept('too large'));
});

it('rolls a choice back when its action refuses it', () => {
  const back = { shown: ['x'], message: 'too large. No changes applied.', invalid: null, title: '', validity: '' };
  for (const html of ['<input type="range">', '<input type="checkbox">', '<select></select>', RADIO])
    expect(refuse(withAction(html), 'too large'), html).toEqual(back);
  // A value that the browser restored runs no action.
  expect(refuse(withAction('<input type="range">'), 'too large', { reader: false })).toEqual(kept('too large'));
});

it('rolls radio buttons back without a word when they have no action', () => {
  const back = { shown: ['x'], message: '', invalid: null, title: '', validity: '' };
  expect(refuse(RADIO, 'too large')).toEqual(back);
  expect(refuse(withAction(RADIO), 'too large', { reader: false })).toEqual(back);
});

it('words the length of a text for the reader, but not for other controls or for the message of an action', () => {
  const problem = '"x" has string length 9, expected 1..8';
  expect(refuse('<input type="text" aria-label="Name">', problem, { text: true })).toEqual(kept('Name needs 1 to 8 characters'));
  expect(refuse('<input type="text" aria-label="Name">', problem)).toEqual(kept(problem));
  expect(refuse('<select aria-label="Name"></select>', problem, { text: true })).toEqual(kept(problem));
  const own = `<input type="text" aria-label="Name" data-active-message='${problem}'>`;
  expect(refuse(own, problem, { text: true })).toEqual(kept(problem));
});
