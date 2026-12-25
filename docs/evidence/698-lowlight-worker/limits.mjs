// Research limits, not a proof of hard process-memory or scheduler bounds.
export const LIMITS = Object.freeze({ bytes: 2048, line: 192, lines: 80, aggregate: 8192, blocks: 8,
  nodes: 512, depth: 24, perBlockMs: 350, documentMs: 1200 });
export const roles = Object.freeze(['keyword','string','comment','number','literal','title','builtin','meta','operator']);
export function size(source) {
  if (typeof source !== 'string' || source.length > LIMITS.bytes) return null;
  const bytes = new TextEncoder().encode(source).length;
  if (!bytes || bytes > LIMITS.bytes) return null;
  const lines = source.split('\n');
  if (lines.length > LIMITS.lines || lines.some(line => line.length > LIMITS.line)) return null;
  return bytes;
}
export function validSegments(segments, source) {
  if (!Array.isArray(segments) || segments.length > LIMITS.nodes) return false;
  let offset = 0;
  for (const segment of segments) {
    if (!Array.isArray(segment) || segment.length !== 2) return false;
    const [role, text] = segment;
    if (role !== null && !roles.includes(role)) return false;
    if (typeof text !== 'string' || !text || text.length > source.length - offset ||
      source.slice(offset, offset + text.length) !== text) return false;
    offset += text.length;
  }
  return offset === source.length;
}
