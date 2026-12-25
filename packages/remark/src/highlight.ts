import { utf8Bytes } from '@vchernoy/calc';

/** Limits derived from the #698 experiment. A deadline is not a heap or realtime CPU guarantee. */
export const CODE_HIGHLIGHT_LIMITS = Object.freeze({
  bytes: 2048, line: 192, lines: 80, aggregate: 8192, blocks: 8,
  nodes: 512, depth: 24, perBlockMs: 350, documentMs: 1200,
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
