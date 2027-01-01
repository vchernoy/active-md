import type { AttributeProblem } from './attribute-problems.js';

/** What to tell the author about one attribute: why it isn't read as written, and the spelling that works. */
export function attributeHint({ key, value, quote: endedBy }: AttributeProblem): string {
  // `apply="{fund: "SPY"}"`: the value ended at its second quote, and the text after it is not an attribute (#595).
  if (endedBy) {
    const other = endedBy === '"' ? "'" : '"';
    return `\`${key}=${value}\` ends at the second ${endedBy}, so the attributes are not read. Put the value in the other quotes, \`${key}=${other}…${other}\`, or define the text in a calc block and use its name.`;
  }
  const quote = value.includes('"') ? "'" : '"';
  // This is source text: keep existing character references for the parser to decode once.
  const quoted = value.replaceAll(quote, quote === '"' ? '&quot;' : '&#39;');
  const reason = /[<>="'`{}]/.test(value)
    ? 'contains a character that is not allowed in an unquoted attribute'
    : 'has a space, so the attribute ends early';
  return `\`${key}=${value}\` ${reason}. Put it in quotes: \`${key}=${quote}${quoted}${quote}\``;
}
