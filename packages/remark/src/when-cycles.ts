import type { WhenSteps } from './when-steps.js';

/**
 * The conditions at which a cycle closes, as they are found. `graph`: for each condition, the gates of the inputs
 * that it depends on. The search keeps its own stack, since the chains of an untrusted document can be deeper than the JS stack.
 */
export function findCycles(graph: readonly ReadonlySet<number>[], steps: WhenSteps): number[] {
  const found: number[] = [];
  const state: ('open' | 'done' | undefined)[] = new Array(graph.length);
  for (let start = 0; start < graph.length; start++) {
    steps.take();
    steps.moveTo(start);
    if (state[start]) continue;
    const stack = [{ index: start, edges: graph[start]!.values() }];
    state[start] = 'open';
    while (stack.length) {
      steps.take();
      const { index, edges } = stack.at(-1)!;
      steps.moveTo(index);
      const next = edges.next();
      if (next.done) { state[index] = 'done'; stack.pop(); continue; }
      if (state[next.value] === 'open') found.push(index);
      else if (!state[next.value]) {
        state[next.value] = 'open';
        stack.push({ index: next.value, edges: graph[next.value]!.values() });
      }
    }
  }
  return found;
}
