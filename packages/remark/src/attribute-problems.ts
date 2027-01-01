/** `key=value` as written in the block, and where the key starts in it. `quote`: the one that ended a quoted value too early. */
export type AttributeProblem = { key: string; value: string; at: number; quote?: string };

/**
 * Unquoted `key=value` pairs with forbidden characters or whose value runs past a space. Bare words that start
 * with a letter stay valid: they are boolean attributes (`{tolerance=1e-3 relative}`), which each directive
 * validates itself. Anything else after the value (`- b`, `+ 1`, `2`, `(a, b)`) is the rest of an expression.
 */
export function unquoted(body: string): AttributeProblem[] {
  const problems: AttributeProblem[] = [];
  // Sticky regexes match at an index without copying the rest of the body, so the scan stays linear.
  const attribute = /(?:[A-Za-z_:][\w.:-]*=|[.#][\w-])/y;
  const keyAt = /[^\s="'}]+/y;
  const space = /\s/;
  let i = 0;
  while (i < body.length) {
    while (i < body.length && space.test(body[i]!)) i++;
    if (i >= body.length) break;
    const at = i;
    keyAt.lastIndex = i;
    const key = keyAt.exec(body)?.[0];
    if (!key) { i++; continue; }
    i += key.length;
    // micromark allows spaces around `=`: `value = a` and `max= "2 * 3"` are attributes too.
    let eq = i;
    while (eq < body.length && space.test(body[eq]!)) eq++;
    if (body[eq] !== '=') continue;
    i = eq + 1;
    while (i < body.length && space.test(body[i]!)) i++;
    const quote = body[i];
    if (quote === '"' || quote === "'") {
      const close = body.indexOf(quote, i + 1);
      // Only a space or the end of the block may follow a quoted value: anything else is the rest of a
      // value that holds its own quote, and micromark rejects the whole block.
      if (close >= 0 && close + 1 < body.length && !space.test(body[close + 1]!)) {
        problems.push({ key, value: body.slice(i, close + 1), at, quote });
        break;
      }
      i = close < 0 ? body.length : close + 1;
      continue;
    }
    const valueStart = i;
    while (i < body.length && !space.test(body[i]!)) i++;
    // The value continues when what follows the space is not the start of another attribute.
    let end = i;
    for (;;) {
      let next = end;
      while (next < body.length && space.test(body[next]!)) next++;
      attribute.lastIndex = next;
      if (next >= body.length || attribute.test(body)) break;
      end = next;
      while (end < body.length && !space.test(body[end]!)) end++;
    }
    const rest = body.slice(i, end).trim().split(/\s+/).filter(Boolean);
    // A word starting with a letter can be a boolean attribute (`relative`); anything else (`-`, `-1`, `+`,
    // `2`, `(a,`) is the rest of an expression.
    const value = body.slice(valueStart, end);
    if (/[<>="'`{}]/.test(value) || (end > i && rest.some(word => !/^[A-Za-z_][\w:.-]*$/.test(word)))) problems.push({ key, value, at });
    i = end;
  }
  return problems;
}

/**
 * A problem with its value as the author wrote it: a Calc block (`max={ u = 10; u * 100 }`) was cut at its first `}`, so
 * its value goes on in the source (#217). `keyAt`: where the key is in the source.
 */
export function withWholeBlock(problem: AttributeProblem, source: string, keyAt: number): AttributeProblem {
  const { key, value, quote } = problem;
  if (quote || !/[{}]/.test(value)) return problem;
  const valueAt = source.indexOf(value, keyAt + key.length);
  return valueAt < 0 ? problem : { ...problem, value: bracedValue(source, valueAt + value.length, value) };
}

/**
 * The value as written in the source, extended past the `}` that ended the attribute block until its braces
 * balance, on the same line. `from` is just after the truncated value; at most one line is read.
 */
function bracedValue(source: string, from: number, value: string): string {
  let depth = 0;
  for (const c of value) depth += c === '{' ? 1 : c === '}' ? -1 : 0;
  if (depth <= 0) return value;
  let i = from;
  for (; i < source.length && source[i] !== '\n' && depth > 0; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') depth--;
  }
  return depth === 0 ? value + source.slice(from, i) : value;
}
