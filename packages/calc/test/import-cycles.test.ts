import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/**
 * The modules in the same folder that a source runs before itself. TypeScript drops an import or export of types alone,
 * so `import type …` and `import { type A, type B } …` don't count.
 */
function importsAtRunTime(source: string): string[] {
  const statements = source.matchAll(/^(?:import|export)\s+(type\s+)?(?:([^'";]*?)\s*from\s*)?'\.\/([\w-]+)\.js';/gm);
  return [...statements].filter(([, type, names]) => {
    const listed = names?.match(/^\{([^}]*)\}$/)?.[1]?.split(',').map(n => n.trim()).filter(Boolean);
    return !type && !listed?.every(n => n.startsWith('type '));
  }).map(([, , , module]) => module!);
}

/** The first cycle found, as the path from a module back to itself, or nothing. */
function findCycle(imports: ReadonlyMap<string, readonly string[]>): string[] {
  const done = new Set<string>();
  const visit = (module: string, path: readonly string[]): string[] => {
    const from = path.indexOf(module);
    if (from >= 0) return [...path.slice(from), module];
    if (done.has(module)) return [];
    for (const next of imports.get(module) ?? []) {
      const cycle = visit(next, [...path, module]);
      if (cycle.length) return cycle;
    }
    done.add(module);
    return [];
  };
  for (const module of imports.keys()) {
    const cycle = visit(module, []);
    if (cycle.length) return cycle;
  }
  return [];
}

it('reads the imports that run', () => {
  expect(importsAtRunTime(`import { a } from './a.js';
import { b, type B } from './b.js';
import {
  type C,
  c,
} from './c.js';
import * as d from './d.js';
import './e.js';
export { f } from './f.js';
export * from './g.js';
import type { T } from './no-1.js';
import { type T, type U } from './no-2.js';
export type { T } from './no-3.js';
export { type T } from './no-4.js';
import { x } from 'elsewhere';
const text = "import { y } from './no-5.js';";`)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
});

it('finds a cycle, and nothing where two paths meet', () => {
  expect(findCycle(new Map([['a', ['b', 'c']], ['b', ['d']], ['c', ['d']], ['d', []]]))).toEqual([]);
  expect(findCycle(new Map([['a', ['b']], ['b', ['c']], ['c', ['d', 'b']], ['d', []]]))).toEqual(['b', 'c', 'b']);
});

// In a cycle, one module runs before something that it imports is there, and which one depends on where a host starts.
it('no modules of calc import one another in a cycle when they run', () => {
  const folder = new URL('../src/', import.meta.url);
  const files = readdirSync(folder).filter(f => f.endsWith('.ts'));
  const imports = new Map(files.map(f => [f.slice(0, -3), importsAtRunTime(readFileSync(new URL(f, folder), 'utf8'))]));
  // The sources were found and read, and each import leads to one of them.
  expect(imports.get('records')).toContain('resolve-call');
  expect([...imports.values()].flat().filter(m => !imports.has(m))).toEqual([]);
  expect(findCycle(imports)).toEqual([]);
});
