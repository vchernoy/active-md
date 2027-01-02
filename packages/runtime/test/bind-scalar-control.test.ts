// @vitest-environment jsdom
import { createSession, parse } from '@vchernoy/calc';
import { expect, it } from 'vitest';
import { bindScalarControl } from '../src/bind-scalar-control.js';
import { createControlMessages } from '../src/control-messages.js';
import { createScalarSync } from '../src/control-sync.js';
import { boxOf } from '../src/number-box.js';

it('leaves a formatted box as it found it when it ends', () => {
  document.body.innerHTML = '<label>Amount <input type="text" role="spinbutton" data-active-format="int" aria-valuenow="5" aria-description="in USD" value="5">'
    + '<span class="active-edit-suffix">USD</span></label>';
  const input = document.querySelector('input')!, suffix = document.querySelector('span')!;
  const session = createSession(parse([{ id: 'calc-1', text: 'input a = 5 in 0..10' }]));
  const controls = new Map([['a', [input]]]);
  const messages = createControlMessages();
  const sync = createScalarSync(session, { controls, arrayControls: new Map(), textNames: new Set(), textArrays: new Set(), selectionInputs: new Map() }, messages);
  const bound = bindScalarControl(input, 'a', { session, locale: 'en-US', messages, sync, text: false, initial: undefined });
  expect(boxOf(input)).toBeDefined();
  // The unit is read with the control, before its message.
  expect(input.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.className)).toEqual(['active-edit-suffix', 'active-input-problem']);
  input.value = '50';
  expect(bound.apply(true)).toBe(false);
  expect(input.getAttribute('aria-invalid')).toBe('true');

  bound.destroy();
  expect(boxOf(input)).toBeUndefined();
  expect(suffix.hasAttribute('id')).toBe(false);
  for (const name of ['aria-describedby', 'aria-invalid', 'title']) expect(input.hasAttribute(name), name).toBe(false);
  expect(input.checkValidity()).toBe(true);
  expect(document.querySelectorAll('.active-input-problem, .active-stepper')).toHaveLength(0);
  input.value = '7';
  input.dispatchEvent(new Event('input'));
  expect(session.inputValues().get('a')).toBe(5);
});
