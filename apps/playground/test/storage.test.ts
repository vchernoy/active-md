// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createDraft } from '../src/draft';
import { readStored, removeStored, writeStored } from '../src/storage';

const DRAFT = 'active-md.playground.source.v1';
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

it('reads what was stored, and nothing for another key or after a removal', () => {
  expect(readStored('a')).toBeNull();
  expect(writeStored('a', '')).toBe(true);
  expect(readStored('a')).toBe('');
  expect(readStored('b')).toBeNull();
  removeStored('a');
  expect(readStored('a')).toBeNull();
});

it.each([
  ['is missing', () => { vi.stubGlobal('localStorage', undefined); }],
  ['refuses', () => {
    const refuse = () => { throw new DOMException('denied', 'SecurityError'); };
    for (const name of ['getItem', 'setItem', 'removeItem'] as const) vi.spyOn(Storage.prototype, name).mockImplementation(refuse);
  }],
])('never throws when the storage %s', (_, block) => {
  localStorage.setItem('a', '1');
  block();
  expect(readStored('a')).toBeNull();
  expect(writeStored('a', '2')).toBe(false);
  expect(() => removeStored('a')).not.toThrow();
  const draft = createDraft(false);
  expect(() => draft.save('text')).not.toThrow();
  expect(draft.read()).toBeNull();
});

it('keeps the draft, an empty one too', () => {
  const draft = createDraft(false);
  expect(draft.read()).toBeNull();
  draft.save('# Mine');
  expect(localStorage.getItem(DRAFT)).toBe('# Mine');
  expect(createDraft(false).read()).toBe('# Mine');
  draft.save('');
  expect(draft.read()).toBe('');
});

it('never reads or replaces the draft for a named example', () => {
  localStorage.setItem(DRAFT, '# Mine');
  const draft = createDraft(true);
  expect(draft.read()).toBeNull();
  draft.save('# Example');
  expect(localStorage.getItem(DRAFT)).toBe('# Mine');
});
