/**
 * The browser's storage for this site. It can be missing, full or forbidden, and the Playground works without it, so
 * nothing here throws: then a read finds nothing, and a write says that it failed.
 */
export function readStored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** Whether the value is stored now. */
export function writeStored(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch { return false; }
}

export function removeStored(key: string): void {
  try { localStorage.removeItem(key); } catch { /* then nothing was stored either */ }
}
