import { parseFormat, type Format } from '@vchernoy/calc';

export type NumericBinding = { expression: string; format?: Format; problem?: string };

/** A single optional format separator; pipes are not calc operators. */
export function numericBinding(source: string): NumericBinding {
  // Split at `|` outside braces only, so a Calc block keeps its text (#217).
  const parts: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '{') depth++;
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
  return typeof format === 'string' ? { expression, problem: format } : { expression, format };
}
