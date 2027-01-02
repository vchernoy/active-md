import type { InputValue } from '@vchernoy/calc';
import { readSnapshot, snapshot } from './snapshot';
import { readStored, removeStored, writeStored } from './storage';

// Local JSON is measured in JS code units. The link transport has separate byte limits.
const MAX_LOCAL_CHARS = 500_000;
const MAX_LOCAL_INPUTS = 2000;

/** The reader's values (#203), kept in this browser for one document: the draft or a named example. */
export type SavedInputs = {
  /** Something is saved for this document, for whatever text. */
  exist(): boolean;
  /** The values saved for exactly this text; malformed entries are dropped. */
  of(text: string): Map<string, InputValue> | undefined;
  save(text: string, values: ReadonlyMap<string, InputValue>): void;
  forget(): void;
  /**
   * For a shared link: it opens with authored defaults, or with the values its sender chose to include (#293), even in
   * a browser that saved values for the same text, and it never overwrites or clears those. Until `restart`, nothing is
   * read, saved or forgotten.
   */
  pause(): void;
  /** For a new text: forgets the values of the old one, and remembers values again. */
  restart(): void;
};

/** `say` tells the reader that values could not be saved. */
export function createSavedInputs(context: string, say: (text: string) => void): SavedInputs {
  const key = `active-md.playground.inputs.v1:${context}`;
  let paused = false;
  const forget = () => { if (!paused) removeStored(key); };
  return {
    exist: () => readStored(key) !== null,
    of: text => (paused ? undefined : decode(readStored(key), text)),
    save(text, values) {
      if (paused) return;
      const entry = encode(text, values);
      if (entry !== undefined && writeStored(key, entry)) return;
      forget();
      say('Could not save these reader values for reload. You can still use them in this tab.');
    },
    forget,
    pause() { paused = true; },
    restart() {
      paused = false;
      forget();
    },
  };
}

/** FNV-1a: saved reader values apply only to the exact source they were chosen for. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

/** Undefined when the values are too many or too long. */
function encode(text: string, values: ReadonlyMap<string, InputValue>): string | undefined {
  try {
    const entry = JSON.stringify({ source: fingerprint(text), ...snapshot(values) });
    return entry.length <= MAX_LOCAL_CHARS ? entry : undefined;
  } catch { return undefined; }
}

function decode(entry: string | null, text: string): Map<string, InputValue> | undefined {
  if (!entry || entry.length > MAX_LOCAL_CHARS) return undefined;
  try {
    const saved: unknown = JSON.parse(entry);
    if (!saved || typeof saved !== 'object') return undefined;
    const { source: print, inputs, state } = saved as { source?: unknown; inputs?: unknown; state?: unknown };
    if (print !== fingerprint(text) || !inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return undefined;
    const values = new Map<string, InputValue>();
    for (const [name, value] of Object.entries(inputs)) if (typeof value === 'number' && Number.isFinite(value)) values.set(name, value);
    if (values.size > MAX_LOCAL_INPUTS) return undefined;
    if (state !== undefined) {
      const restored = readSnapshot(state, MAX_LOCAL_INPUTS - values.size);
      if (!restored) return undefined;
      for (const [name, value] of restored.inputs) {
        if (values.has(name)) return undefined;
        values.set(name, value);
      }
    }
    return values.size ? values : undefined;
  } catch { return undefined; }
}
