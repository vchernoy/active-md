import { CODE_HIGHLIGHT_LIMITS } from '@vchernoy/remark-active/highlight';

export const CODE_HIGHLIGHT_ROLES = Object.freeze([
  'keyword', 'string', 'comment', 'number', 'literal', 'title', 'builtin', 'meta', 'operator',
] as const);
export type HighlightRole = typeof CODE_HIGHLIGHT_ROLES[number];
export type HighlightSegment = [HighlightRole | null, string];

/** A deserialized reply must reproduce the original UTF-16 units exactly, with a fixed role palette. */
export function validHighlightSegments(segments: unknown, source: string): segments is HighlightSegment[] {
  if (!Array.isArray(segments) || segments.length > CODE_HIGHLIGHT_LIMITS.nodes) return false;
  let offset = 0;
  for (const segment of segments) {
    if (!Array.isArray(segment) || segment.length !== 2) return false;
    const [role, text] = segment;
    if (role !== null && !CODE_HIGHLIGHT_ROLES.some(r => r === role)) return false;
    if (typeof text !== 'string' || !text || text.length > source.length - offset ||
      source.slice(offset, offset + text.length) !== text) return false;
    offset += text.length;
    // Keep a surrogate pair in one DOM segment; two spanning elements could
    // render the halves independently even when their concatenation is equal.
    if (offset < source.length) {
      const left = source.charCodeAt(offset - 1), right = source.charCodeAt(offset);
      if (left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff) return false;
    }
  }
  return offset === source.length;
}
