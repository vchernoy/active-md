import { tokenize } from './lexer.js';
import type { ModuleWriter } from './module-writer.js';
import { InvalidModule } from './plain-data.js';

/** Writes the body of a module that a host gives as Calc source. What it says is checked later, when `prepareModules` parses it. */
export function writeLibrary(source: unknown, out: ModuleWriter): void {
  if (typeof source !== 'string') throw new InvalidModule('expected Calc source');
  out.write(source); // First, so that a source over the limit isn't read.
  if (closesWrapper(source)) throw new InvalidModule('unexpected module closing brace');
}

/** Whether a body closes the `module name { … }` around it. Only actual brace tokens affect scope, not those in texts and comments. */
function closesWrapper(source: string): boolean {
  let depth = 0;
  for (const t of tokenize('', source)) {
    if (t.t !== 'op') continue;
    if (t.value === '{') depth++;
    if (t.value === '}' && --depth < 0) return true;
  }
  return false;
}
