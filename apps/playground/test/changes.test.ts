import { expect, it } from 'vitest';
import { createChanges } from '../src/changes';

it('tells whether there was a change since a moment', () => {
  const changes = createChanges();
  const first = changes.since();
  expect(first()).toBe(true);
  changes.add();
  const second = changes.since();
  expect([first(), second()]).toEqual([false, true]);
  changes.add();
  expect([first(), second()]).toEqual([false, false]);
  expect(changes.count()).toBe(2);
});

it('counts each kind on its own', () => {
  const edits = createChanges(), turns = createChanges();
  const same = edits.since();
  turns.add();
  expect(same()).toBe(true);
  expect(edits.count()).toBe(0);
});
