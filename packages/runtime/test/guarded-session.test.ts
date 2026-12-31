// @vitest-environment jsdom
import { createSession } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { expect, it, vi } from 'vitest';
import { collectDocumentControls } from '../src/document-controls.js';
import { findDoc, readDocumentProgram } from '../src/document-program.js';
import { guardChanges, guardSet } from '../src/guarded-session.js';

/** `size` is offered as 1 or 2 though the model takes 0..9; `n` has a slider narrower than its range. */
const MD = '```calc\ninput size = 1 in 0..9\ninput n = 3 in 0..100\ninput seed = 5 in 0..9\n```\n\n' +
  ':::radio[Size]{input=size}\n::option[Small]{value=1}\n::option[Large]{value=2}\n:::\n\n:input[n]{widget=slider min=0 max=10}\n';

function setup(applied: (name: string) => void = () => {}) {
  const host = document.createElement('div');
  host.innerHTML = renderActive(MD).html;
  const doc = findDoc(host);
  const { program } = readDocumentProgram(doc, {});
  const session = createSession(program);
  const found = collectDocumentControls(doc, program, true);
  guardSet(session, found);
  guardChanges(session, found, new Set(['seed']), applied);
  return session;
}
const values = (session: ReturnType<typeof setup>) => Object.fromEntries(session.allInputValues());

it('refuses a choice the page does not offer, but not a number outside a slider', () => {
  const session = setup();
  expect(session.set('size', 5)).toBe('choose an available option');
  expect(session.set('n', 50)).toBeUndefined();
  expect(values(session)).toEqual({ size: 1, n: 50, seed: 5 });
});

it('changes several inputs only when every one fits, and never a quiz seed', () => {
  const session = setup();
  expect(session.setMany(new Map([['n', 7], ['size', 5]]))).toContain('choose an available option');
  expect(session.setMany(new Map([['n', 7], ['seed', 1]]))).toContain('cannot update a quiz seed');
  expect(values(session)).toEqual({ size: 1, n: 3, seed: 5 });
  expect(session.setMany(new Map([['n', 7], ['size', 2]]))).toBeUndefined();
  expect(values(session)).toEqual({ size: 2, n: 7, seed: 5 });
});

it('holds an action to the bounds of the controls too, and reports what an accepted one wrote', () => {
  const applied = vi.fn();
  const session = setup(applied);
  expect(session.apply('{n: 50}')).toBeTruthy();
  expect(applied).not.toHaveBeenCalled();
  expect(session.apply('{n: 3, size: 2}')).toBeUndefined();
  // `n` already was 3: it is reported as well, so a control with an invalid draft can show it again.
  expect(applied.mock.calls.flat().sort()).toEqual(['n', 'size']);
});
