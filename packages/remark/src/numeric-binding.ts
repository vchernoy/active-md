import { parseFormat, type Format } from '@vchernoy/calc';

/**
 * What is inside a `{{expression | format}}`. `spec` is the format as written, for the browser, which reads it again.
 * Take it from here: a `|` in the source may also be part of the expression (#866).
 */
export type NumericBinding = { expression: string; format?: Format; spec?: string; problem?: string };

/** A single optional format separator; pipes are not calc operators. */
export function numericBinding(source: string): NumericBinding {
  // Split at `|` outside braces and Calc strings only (#217, #873).
  const parts: string[] = [];
  let depth = 0, from = 0, comment = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\n') comment = false;
    else if (c === '/' && source[i + 1] === '/') comment = true;
    else if (c === '"' && !comment) {
      // Match the Calc lexer: escapes consume the next character, except a newline.
      // Leave validation (including unterminated strings) to Calc itself.
      while (i + 1 < source.length && source[i + 1] !== '\n') {
        const ch = source[++i];
        if (ch === '"') break;
        if (ch === '\\' && i + 1 < source.length && source[i + 1] !== '\n') i++;
      }
    } else if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
    else if (c === '|' && depth === 0) { parts.push(source.slice(from, i)); from = i + 1; }
  }
  parts.push(source.slice(from));
  const expression = parts[0]!.trim();
  if (parts.length === 1) return { expression };
  if (parts.length !== 2) return { expression, problem: 'use one | format separator' };
  const spec = parts[1]!.trim();
  if (!expression || !spec) return { expression, problem: 'expected expression | format' };
  const format = parseFormat(spec);
  return typeof format === 'string' ? { expression, problem: format } : { expression, format, spec };
}
