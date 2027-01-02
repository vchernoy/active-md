import { readStored, writeStored } from './storage';

const KEY = 'active-md.playground.source.v1';

/** The author's own document, kept in this browser from one visit to the next. */
export type Draft = {
  /** The saved text; null without one. */
  read(): string | null;
  save(text: string): void;
};

/** A named example never reads or replaces the draft: its edits stay in the tab. */
export function createDraft(namedExample: boolean): Draft {
  return {
    read: () => (namedExample ? null : readStored(KEY)),
    save(text) { if (!namedExample) writeStored(KEY, text); },
  };
}
