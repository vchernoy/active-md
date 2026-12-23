/*
 * Reserved words: they can't name a value, an input, a function, a parameter, a local, a
 * destructured name or a record field. The list is RESERVED in src/builtins.ts.
 */
import { describe, expect, it } from 'vitest';
import { parse } from '../src/index.js';
import { RESERVED } from '../src/builtins.js';

const errors = (text: string) => parse([{ id: 'b', text }]).diagnostics.filter(d => d.severity === 'error').map(d => d.message);

describe('reserved words', () => {
  it('lists the language keywords and the words kept for future features', () => {
    expect([...RESERVED].sort()).toEqual(['and', 'cond', 'const', 'def', 'do', 'else', 'end', 'false', 'fn', 'for', 'if', 'in', 'input', 'missing', 'new', 'nil', 'none', 'not', 'or', 'then', 'true', 'with'].sort());
  });

  it('rejects each word as any kind of name, at the name', () => {
    for (const word of ['cond', 'true', 'false', 'nil', 'none', 'missing', 'end', 'def', 'for', 'do', 'const']) {
      const message = `"${word}" is a reserved word`;
      // `for` starts a comprehension (#376), so a bare `for` reads as one; `none` is a value (#547).
      for (const text of [`${word} = 1`, `input ${word} = 1`, `fn ${word}(x) x`, `fn f(${word}) 1`, `v = { ${word} = 1; 2 }`, `p = { a: 1 }\n{ a: ${word} } = p`, `r = { ${word}: 1 }`, ...(word === 'for' || word === 'none' ? [] : [`v = ${word} + 1`])])
        expect(errors(text), text).toContain(message);
    }
  });

  it('leaves names that only contain a reserved word alone', () => {
    expect(errors('done = 1\nendpoint = 2\nfalsehood = 3\nconstant = 4\nformat = 5\nv = done + endpoint + falsehood + constant + format')).toEqual([]);
  });
});
