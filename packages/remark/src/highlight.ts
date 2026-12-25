import { utf8Bytes } from '@vchernoy/calc';

/** Limits derived from the #698 experiment. A deadline is not a heap or realtime CPU guarantee. */
export const CODE_HIGHLIGHT_LIMITS = Object.freeze({
  bytes: 2048, line: 192, lines: 80, aggregate: 8192, blocks: 8,
  nodes: 512, depth: 24, perBlockMs: 350, documentMs: 1200,
});

/** Marker discovery is separate from the browser's demand/work limits (#717). */
export const VIEWPORT_HIGHLIGHT_LIMITS = Object.freeze({
  markers: 256, markerBytes: 128 * 1024,
  attempts: 128, bytes: 64 * 1024, domNodes: 8192, bursts: 32, activeMs: 6000,
  delayMs: 120, nearPx: 150, readyMs: 600,
});

/** Check length before walking/encoding text; count the newline actually rendered in <code>. */
export function highlightBytes(source: unknown): number | undefined {
  const limits = CODE_HIGHLIGHT_LIMITS;
  if (typeof source !== 'string' || !source.length || source.length > limits.bytes || !source.trim()) return undefined;
  const bytes = utf8Bytes(source);
  if (bytes > limits.bytes) return undefined;
  const lines = source.split('\n');
  if (lines.length > limits.lines || lines.some(line => line.length > limits.line)) return undefined;
  return bytes;
}
