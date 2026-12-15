// Bounds for document-authored scripts. WASM pages are 64 KiB.
export const MAX_SCULTA_SOURCE = 16_384;
export const MAX_SCULTA_MESH = 4 * 1024 * 1024;
export const SCULTA_MEMORY_PAGES = 2048;

function leb(value: number): number[] {
  const bytes: number[] = [];
  do {
    const tail = value >>> 7;
    bytes.push((value & 127) | (tail ? 128 : 0));
    value = tail;
  } while (value);
  return bytes;
}

/** Cap the single, internally defined memory of the pinned Sculta module. */
export function limitScultaMemory(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  let cursor = 8;
  const read = () => {
    let value = 0;
    for (let shift = 0; shift < 35 && cursor < bytes.length; shift += 7) {
      const byte = bytes[cursor++]!;
      value += (byte & 127) * 2 ** shift;
      if (!(byte & 128) && value <= 0xffffffff) return value;
    }
    throw new Error('Invalid Sculta WASM section');
  };
  while (cursor < bytes.length) {
    const id = bytes[cursor++]!;
    const start = cursor;
    const size = read();
    const end = cursor + size;
    if (end > bytes.length) break;
    if (id !== 5) { cursor = end; continue; }
    if (read() !== 1) break;
    const flags = read();
    if (flags > 1) break;
    const min = read();
    const max = flags === 1 ? Math.min(read(), SCULTA_MEMORY_PAGES) : SCULTA_MEMORY_PAGES;
    if (cursor !== end || min > max) break;

    const section = [1, 1, ...leb(min), ...leb(max)];
    const prefix = [...leb(section.length), ...section];
    const capped = new Uint8Array(start + prefix.length + bytes.length - end);
    capped.set(bytes.subarray(0, start));
    capped.set(prefix, start);
    capped.set(bytes.subarray(end), start + prefix.length);
    return capped;
  }
  throw new Error('Unsupported Sculta WASM memory declaration');
}
