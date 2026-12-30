import type { Parent, Root, RootContent } from 'mdast';
import type { VFile } from 'vfile';

/**
 * Unquoted attribute values end at the first space, so `{value=min(a, b)}` turns a directive into text or
 * splits its attributes, and the resulting error names the wrong cause (#163). This finds directive-shaped
 * source in literal text and reports unquoted values that continue past a space or contain
 * characters micromark forbids unquoted (#172), with the quoted spelling.
 */
export function warnUnquotedAttributes(tree: Root, file: VFile): void {
  const source = String(file.value);
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1);
  const position = (offset: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= offset) lo = mid; else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - lineStarts[lo]! + 1 };
  };
  // At most this many hints per document, so a pathological source can't flood the messages.
  let budget = 50;
  const report = (base: number, body: string, bodyOffset: number) => {
    for (const problem of unquoted(body)) {
      if (budget-- <= 0) return;
      // `apply="{fund: "SPY"}"`: the value ended at its second quote, and the text after it is not an attribute (#595).
      if (problem.quote) {
        const other = problem.quote === '"' ? "'" : '"';
        const message = file.message(
          `\`${problem.key}=${problem.value}\` ends at the second ${problem.quote}, so the attributes are not read. Put the value in the other quotes, \`${problem.key}=${other}…${other}\`, or define the text in a calc block and use its name.`,
          { place: position(base + bodyOffset + problem.at) },
        );
        message.source = 'active-md';
        message.ruleId = 'error';
        continue;
      }
      // A Calc block (`max={ u = 10; u * 100 }`) was cut at its first `}`: quote the whole braced value (#217).
      if (/[{}]/.test(problem.value)) {
        const valueAt = source.indexOf(problem.value, base + bodyOffset + problem.at + problem.key.length);
        if (valueAt >= 0) problem.value = bracedValue(source, valueAt + problem.value.length, problem.value);
      }
      const quote = problem.value.includes('"') ? "'" : '"';
      // This is source text: keep existing character references for the parser to decode once.
      const quoted = problem.value.replaceAll(quote, quote === '"' ? '&quot;' : '&#39;');
      const reason = /[<>="'`{}]/.test(problem.value)
        ? 'contains a character that is not allowed in an unquoted attribute'
        : 'has a space, so the attribute ends early';
      const message = file.message(
        `\`${problem.key}=${problem.value}\` ${reason}. Put it in quotes: \`${problem.key}=${quote}${quoted}${quote}\``,
        { place: position(base + bodyOffset + problem.at) },
      );
      message.source = 'active-md';
      message.ruleId = 'error';
    }
  };

  // Only text the parser left literal can hold a failed directive: link titles and URLs, inline math, code
  // and HTML are not text nodes, so they are never scanned.
  const hasKeys = (obj: Record<string, unknown> | null | undefined): boolean => {
    if (!obj) return false;
    for (const key in obj) if (Object.hasOwn(obj, key)) return true;
    return false;
  };
  const visit = (parent: Parent): void => {
    const children = parent.children as (RootContent & { attributes?: Record<string, unknown> | null })[];
    for (const [index, node] of children.entries()) {
      if (node.type === 'text') {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start === undefined || end === undefined) continue;
        const raw = source.slice(start, end);
        // `:slider[S]{input=x max=a * 2}`: the directive parsed without its attributes, which follow as text.
        const previous = children[index - 1];
        if (previous && raw.startsWith('{') && (previous.type === 'textDirective' || previous.type === 'leafDirective')
          && previous.position?.end.offset === start && !hasKeys(previous.attributes) && /^[A-Za-z]/.test((previous as { name: string }).name)) {
          const close = raw.indexOf('}');
          if (close > 0) {
            const newline = raw.indexOf('\n');
            if (newline < 0 || close < newline) report(start, raw.slice(1, close), 1);
          }
        }
        const seen = file.messages.length;
        scan(raw, start);
        // A `:::when[` or `:::when{` line left as paragraph text is an opener that failed to parse, so the
        // content it should guard is always shown (#595). An unbalanced `[` or `]` in a quoted literal is
        // the usual cause: it ends the directive label early, or never ends it.
        if (parent.type === 'paragraph' && budget > 0 && raw.includes(':::when')) {
          // Lines that already carry an attribute hint from the scan above.
          const hinted = file.messages.length > seen
            ? new Set(file.messages.slice(seen).map(m => m.line))
            : undefined;
          const opener = /^[ \t>]*(:{3,}when[[{])/;
          let from = index === 0 || previous?.type === 'break' ? 0 : raw.indexOf('\n') + 1 || raw.length;
          while (from < raw.length && budget > 0) {
            const colon = opener.exec(raw.slice(from, from + 64));
            if (colon) {
              const at = start + from + colon[0].length - colon[1]!.length;
              const eol = source.indexOf('\n', at);
              const line = source.slice(at, eol < 0 ? source.length : eol);
              const attributes = line.indexOf(']{');
              // A quote in the condition points at a string literal. Otherwise an attribute hint on this same line already says what to fix.
              const literal = colon[1]!.endsWith('[') && line.slice(0, attributes < 0 ? line.length : attributes).includes('"');
              if (literal || !hinted?.has(position(at).line)) {
                budget--;
                const m = file.message(literal
                  ? 'Malformed when condition. Move the string comparison to a named Calc value and use :::when[name].'
                  : 'Malformed when opener, so its content is always shown. Check the brackets of the condition and the attributes after it.', { place: position(at) });
                m.source = 'active-md';
                m.ruleId = 'error';
              }
            }
            from = raw.indexOf('\n', from) + 1 || raw.length;
          }
        }
        continue;
      }
      // A directive that parsed can still have split a value into boolean attributes (`{value=a - b}` gives
      // value=a, -, b): check its own attribute block, which is on its first line.
      if ((node.type === 'textDirective' || node.type === 'leafDirective' || node.type === 'containerDirective')
        && hasKeys(node.attributes)) {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start !== undefined && end !== undefined) {
          let raw = source.slice(start, end);
          const newline = raw.indexOf('\n');
          if (newline >= 0) raw = raw.slice(0, newline);
          // Blank the label: directives inside it are checked on their own, and must not be reported twice.
          const label = node.type === 'containerDirective'
            ? (node.children[0]?.type === 'paragraph' && node.children[0].data?.directiveLabel ? node.children[0].children : [])
            : node.children;
          const from = label[0]?.position?.start.offset;
          const to = label[label.length - 1]?.position?.end.offset;
          if (from !== undefined && to !== undefined && to - start <= raw.length) {
            raw = raw.slice(0, from - start) + ' '.repeat(to - from) + raw.slice(to - start);
          }
          scan(raw, start);
        }
      }
      // Link text (and autolink URLs) is never where a directive's attributes went wrong.
      if (node.type === 'link' || node.type === 'linkReference') continue;
      if ('children' in node) visit(node as Parent);
    }
  };

  /** Directive-shaped text, `:name[label]{body}`, in one linear pass: every lookup of a closing `]` or `}` is O(1). */
  const scan = (text: string, base: number): void => {
    if (!text.includes(':') || !text.includes('{') || !text.includes('}')) return;
    const nextClose = (ch: string) => {
      const next = new Int32Array(text.length + 1).fill(-1);
      for (let i = text.length - 1; i >= 0; i--) next[i] = text[i] === ch ? i : text[i] === '\n' ? -1 : next[i + 1]!;
      return next;
    };
    const brace = nextClose('}');
    const bracket = text.includes('[') ? nextClose(']') : undefined;
    const word = /[\w-]/;
    let i = 0;
    while (i < text.length) {
      if (text[i] !== ':' || (i > 0 && /[\\\w:]/.test(text[i - 1]!))) { i++; continue; }
      let j = i;
      while (text[j] === ':') j++;
      if (!/[A-Za-z]/.test(text[j] ?? '')) { i = j; continue; }
      while (j < text.length && word.test(text[j]!)) j++;
      if (text[j] === '[') {
        const close = bracket?.[j + 1] ?? -1;
        if (close < 0) { i = j; continue; }
        j = close + 1;
      }
      if (text[j] !== '{') { i = j; continue; }
      const close = brace[j + 1] ?? -1;
      if (close < 0) { i = j + 1; continue; }
      report(base, text.slice(j + 1, close), j + 1);
      i = close + 1;
    }
  };

  visit(tree);
}

type Problem = { key: string; value: string; at: number; quote?: string };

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

/**
 * Unquoted `key=value` pairs with forbidden characters or whose value runs past a space. Bare words that start
 * with a letter stay valid: they are boolean attributes (`{tolerance=1e-3 relative}`), which each directive
 * validates itself. Anything else after the value (`- b`, `+ 1`, `2`, `(a, b)`) is the rest of an expression.
 */
export function unquoted(body: string): Problem[] {
  const problems: Problem[] = [];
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
