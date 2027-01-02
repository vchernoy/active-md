import { expect, it } from 'vitest';
import { writeLibrary } from '../src/library-writer.js';
import { createModuleWriter } from '../src/module-writer.js';
import { InvalidModule } from '../src/plain-data.js';

/** The text written for a source, or why it is refused. */
const written = (source: unknown, limit = 1000): string => {
  const out = createModuleWriter(limit);
  try { writeLibrary(source, out); } catch (e) { if (e instanceof InvalidModule) return `refused: ${e.message}`; throw e; }
  return out.take();
};

it.each([
  '', 'x = 1\nexport {x}', 'f = { a: { b: 1 } }', 's = "}" // }', '// }', '"}', '{', 'x = = 1',
])('writes %j as it is', source => {
  expect(written(source)).toBe(source);
});

it.each(['}', 'x = 1 }\ninput y = 2\nmodule m {', '{}}', '} {', '"a" }', '// a\n}', '(}'])('refuses %j, which closes the module', source => {
  expect(written(source)).toBe('refused: unexpected module closing brace');
});

it('takes only a text', () => {
  for (const source of [undefined, null, 1, ['x'], new String('x')]) expect(written(source)).toBe('refused: expected Calc source');
});

it('checks the limit before it reads the source', () => {
  expect(written('}}', 1)).toBe('refused: modules exceed the Calc source limit');
  expect(written('{}', 2)).toBe('{}');
});
