import { describe, expect, it } from 'vitest';
import { limitScultaMemory, SCULTA_MEMORY_PAGES } from '../src/sculta-limits';

describe('Sculta worker memory ceiling', () => {
  const header = [0, 97, 115, 109, 1, 0, 0, 0];
  const memoryExport = [7, 7, 1, 3, 109, 101, 109, 2, 0];

  it('caps a defined memory without a declared maximum', async () => {
    const bytes = Uint8Array.from([...header, 5, 3, 1, 0, 1, ...memoryExport]);
    const { instance } = await WebAssembly.instantiate(limitScultaMemory(bytes));
    const memory = instance.exports.mem as WebAssembly.Memory;
    expect(memory.buffer.byteLength).toBe(65_536);
    expect(() => memory.grow(SCULTA_MEMORY_PAGES)).toThrow(RangeError);
  });

  it('keeps an existing lower maximum and rejects an unrecognized layout', async () => {
    const bytes = Uint8Array.from([...header, 5, 4, 1, 1, 1, 2, ...memoryExport]);
    expect(limitScultaMemory(bytes)).toEqual(bytes);
    expect(() => limitScultaMemory(Uint8Array.from(header))).toThrow('Unsupported');
  });
});
