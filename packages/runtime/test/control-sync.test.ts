// @vitest-environment jsdom
import { createSession, parse } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { expect, it, vi } from 'vitest';
import type { Control } from '../src/control-kinds.js';
import { createControlMessages } from '../src/control-messages.js';
import { createScalarSync, createSelectionSync } from '../src/control-sync.js';
import { collectDocumentControls } from '../src/document-controls.js';
import { findDoc, readDocumentProgram } from '../src/document-program.js';

/** A document's controls without a mount: nothing listens, so only the sync writes to them. */
function setup(md: string) {
  const host = document.createElement('div');
  host.innerHTML = renderActive(md).html;
  const doc = findDoc(host);
  const { program } = readDocumentProgram(doc, {});
  const session = createSession(program);
  const found = collectDocumentControls(doc, program, true);
  return { session, found, messages: createControlMessages() };
}

const NUMBERS = '```calc\ninput n = 3 in 0..10\n```\n\n:edit{input=n} :input[n]{widget=slider}\n';

it('shows the accepted value in every control but the one being edited', () => {
  const { session, found, messages } = setup(NUMBERS);
  const [box, slider] = found.controls.get('n') as HTMLInputElement[];
  const sync = createScalarSync(session, found, messages);
  box!.value = '7.0';
  const problem = sync.submit(box!, () => { const result = session.set('n', 7); sync.changed('n'); return result; });
  expect(problem).toBeUndefined();
  expect([box!.value, slider!.value]).toEqual(['7.0', '7']);
  // The edit is over: a change from the host reaches both.
  session.set('n', 4);
  sync.changed('n');
  expect([box!.value, slider!.value]).toEqual(['4', '4']);
});

it('is no longer in the edit after one that threw', () => {
  const { session, found, messages } = setup(NUMBERS);
  const [box] = found.controls.get('n') as HTMLInputElement[];
  const sync = createScalarSync(session, found, messages);
  box!.value = '9';
  expect(() => sync.submit(box!, () => { throw new Error('host'); })).toThrow('host');
  sync.changed('n');
  expect(box!.value).toBe('3');
});

it('clears the message and the unfinished composition of a control it writes to', () => {
  const { session, found, messages } = setup(NUMBERS);
  const [box] = found.controls.get('n') as Control[];
  const { message } = messages.add(box!);
  message.textContent = 'enter a number';
  box!.setAttribute('aria-invalid', 'true');
  const drop = vi.fn();
  const sync = createScalarSync(session, found, messages);
  sync.onReplace(box!, drop);
  sync.showAll();
  expect(drop).toHaveBeenCalledTimes(1);
  expect([message.textContent, box!.hasAttribute('aria-invalid')]).toEqual(['', false]);
});

it('keeps groups that choose from the same array in step', () => {
  const group = (title: string) => `:::checkbox[${title}]{input=picks}\n::option[One]{value=1}\n::option[Two]{value=2}\n::option[Three]{value=3}\n:::\n\n`;
  const { session, found, messages } = setup('```calc\ninput picks = [1, 3] in 0..9\n```\n\n' + group('A') + group('B'));
  const groups = found.arrayControls.get('picks')!;
  expect(groups).toHaveLength(2);
  const checked = () => groups.map(el => [...el.querySelectorAll('input')].map(input => input.checked));
  const sync = createSelectionSync(session, found, messages);
  session.set('picks', [2]);
  sync.changed('picks');
  expect(checked()).toEqual([[false, true, false], [false, true, false]]);
});
