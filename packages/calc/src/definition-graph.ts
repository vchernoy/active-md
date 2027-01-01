import { createIndexHeap } from './index-heap.js';
import type { Definition } from './types.js';

/**
 * Which definitions read which. Definitions are in a valid order: each reads only earlier ones. A pass visits only what
 * a change reaches (#371): the later definitions that read each definition are listed once, so a change costs what it
 * reaches, not the length of the program.
 */
export type DefinitionGraph = {
  /**
   * Visit the definitions that changes of `names` (definitions or array inputs) reach, in document order, each once.
   * `visit` says whether the definition's result changed: only then are its readers visited.
   */
  walk(names: Iterable<string>, visit: (definition: Definition) => boolean): void;
};

/** `arrays`: the array inputs (#86), which are not definitions themselves. */
export function createDefinitionGraph(definitions: readonly Definition[], arrays: Iterable<string>): DefinitionGraph {
  const indexOf = new Map<string, number>();
  definitions.forEach((d, i) => indexOf.set(d.name, i));
  const readers: number[][] = definitions.map(() => []);
  const arrayReaders = new Map<string, number[]>([...arrays].map(name => [name, []]));
  definitions.forEach((d, i) => {
    for (const dep of d.deps) {
      const j = indexOf.get(dep);
      if (j !== undefined && j < i) readers[j]!.push(i);
      arrayReaders.get(dep)?.push(i);
    }
  });
  // Marks a definition queued in the current pass, so each is queued once without clearing an array per pass.
  const queued = new Uint32Array(definitions.length);
  let pass = 0;
  return {
    walk: (names, visit) => {
      pass++;
      const heap = createIndexHeap();
      const queue = (i: number): void => {
        if (queued[i] === pass) return;
        queued[i] = pass;
        heap.push(i);
      };
      for (const name of names) {
        const i = indexOf.get(name);
        if (i !== undefined) queue(i);
        for (const j of arrayReaders.get(name) ?? []) queue(j);
      }
      for (let i = heap.pop(); i !== undefined; i = heap.pop()) {
        if (visit(definitions[i]!)) for (const j of readers[i]!) queue(j);
      }
    },
  };
}
