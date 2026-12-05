import type { Parent, Root } from 'mdast';
import type { VFile } from 'vfile';

/**
 * Unquoted attribute values end at the first space, so `{value=min(a, b)}` turns a directive into text or
 * splits its attributes, and the resulting error names the wrong cause (#163). This finds directive-shaped
 * source in paragraphs (outside inline code and HTML) and reports each unquoted value that continues past a
 * space, with the quoted spelling.
 */
export function warnUnquotedAttributes(tree: Root, file: VFile): void {
  const source = String(file.value);
  const visit = (parent: Parent): void => {
    for (const node of parent.children) {
      if (node.type === 'code' || node.type === 'inlineCode' || node.type === 'html') continue;
      if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell') {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start === undefined || end === undefined) continue;
        // Inline code and HTML stay literal: blank them out, keeping offsets.
        let text = source.slice(start, end);
        const literal = (n: Parent): void => {
          for (const child of n.children) {
            const s = child.position?.start.offset;
            const e = child.position?.end.offset;
            if ((child.type === 'inlineCode' || child.type === 'html') && s !== undefined && e !== undefined) {
              text = text.slice(0, s - start) + ' '.repeat(e - s) + text.slice(e - start);
            } else if ('children' in child) literal(child as Parent);
          }
        };
        literal(node);
        check(text, start);
        continue;
      }
      if ('children' in node) visit(node as Parent);
    }
  };

  const check = (text: string, base: number): void => {
    const directive = /(?<![\\\w:])(:{1,})[A-Za-z][\w-]*(?:\[[^\]\n]*\])?\{([^}\n]*)\}/g;
    for (const match of text.matchAll(directive)) {
      const bodyStart = match.index + match[0].length - match[2]!.length - 1;
      for (const problem of unquoted(match[2]!)) {
        const offset = base + bodyStart + problem.at;
        const place = position(offset);
        const quote = problem.value.includes('"') ? "'" : '"';
        const message = file.message(
          `\`${problem.key}=${problem.value}\` has a space, so the attribute ends early. Put it in quotes: \`${problem.key}=${quote}${problem.value}${quote}\``,
          { place },
        );
        message.source = 'active-md';
        message.ruleId = 'error';
      }
    }
  };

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

  visit(tree);
}

type Problem = { key: string; value: string; at: number };

/**
 * Unquoted `key=value` pairs whose value runs on past a space into text that can't be an attribute. Bare
 * words stay valid: they are boolean attributes (`{tolerance=1e-3 relative}`), which the directive parser
 * accepts and each directive validates itself. Text like `+`, `*` or `min(a,` makes the parser give up.
 */
export function unquoted(body: string): Problem[] {
  const problems: Problem[] = [];
  const attribute = /^(?:[A-Za-z_:][\w.:-]*=|[.#][\w-])/;
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i]!)) i++;
    if (i >= body.length) break;
    const at = i;
    const key = /^[^\s="'}]+/.exec(body.slice(i))?.[0];
    if (!key) { i++; continue; }
    i += key.length;
    if (body[i] !== '=') continue;
    i++;
    const quote = body[i];
    if (quote === '"' || quote === "'") {
      const close = body.indexOf(quote, i + 1);
      i = close < 0 ? body.length : close + 1;
      continue;
    }
    const valueStart = i;
    while (i < body.length && !/\s/.test(body[i]!)) i++;
    // The value continues when what follows the space is not the start of another attribute.
    let end = i;
    for (;;) {
      let next = end;
      while (next < body.length && /\s/.test(body[next]!)) next++;
      if (next >= body.length || attribute.test(body.slice(next))) break;
      end = next;
      while (end < body.length && !/\s/.test(body[end]!)) end++;
    }
    const rest = body.slice(i, end).trim().split(/\s+/).filter(Boolean);
    if (end > i && rest.some(word => !/^[\w:.-]+$/.test(word))) problems.push({ key, value: body.slice(valueStart, end), at });
    i = end;
  }
  return problems;
}
