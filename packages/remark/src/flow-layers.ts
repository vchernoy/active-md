/** An edge between two nodes, by their indexes. */
export type FlowLink = { from: number; to: number };
/** The nodes right before and right after each node. */
export type FlowNeighbors = { before: number[][]; after: number[][] };

/**
 * Which edges go back: those that lead to a node that is still open in a depth-first search, a self-loop too. Roots and
 * edges are taken in source order. Without these edges the graph has no cycle. Iterative, so no input can deepen the call stack.
 */
export function backEdges(count: number, edges: readonly FlowLink[]): boolean[] {
  const out: number[][] = Array.from({ length: count }, () => []);
  edges.forEach((e, i) => out[e.from]!.push(i));
  const back = edges.map(() => false);
  const state = new Array<'new' | 'open' | 'done'>(count).fill('new');
  for (let root = 0; root < count; root++) {
    if (state[root] !== 'new') continue;
    const path: { node: number; next: number }[] = [{ node: root, next: 0 }];
    state[root] = 'open';
    while (path.length) {
      const top = path[path.length - 1]!;
      const edge = out[top.node]![top.next++];
      if (edge === undefined) { state[top.node] = 'done'; path.pop(); continue; }
      const to = edges[edge]!.to;
      if (state[to] === 'open') back[edge] = true;
      else if (state[to] === 'new') { state[to] = 'open'; path.push({ node: to, next: 0 }); }
    }
  }
  return back;
}

/** The neighbors of each node, in the order of the edges. */
export function flowNeighbors(count: number, edges: readonly FlowLink[]): FlowNeighbors {
  const before: number[][] = Array.from({ length: count }, () => []);
  const after: number[][] = Array.from({ length: count }, () => []);
  for (const { from, to } of edges) { before[to]!.push(from); after[from]!.push(to); }
  return { before, after };
}

/** The layer of each node in a graph without cycles: the length of the longest path that leads to it. */
export function longestPaths({ before, after }: FlowNeighbors): number[] {
  const layer = before.map(() => 0);
  const waiting = before.map(nodes => nodes.length);
  // A node joins the queue once every node before it has its layer.
  const queue = [...waiting.keys()].filter(node => waiting[node] === 0);
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head]!;
    for (const next of after[node]!) {
      layer[next] = Math.max(layer[next]!, layer[node]! + 1);
      if (--waiting[next]! === 0) queue.push(next);
    }
  }
  return layer;
}
