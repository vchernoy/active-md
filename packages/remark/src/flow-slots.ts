import type { FlowNeighbors } from './flow-layers.js';

const mean = (nodes: readonly number[], of: readonly number[]) => nodes.reduce((sum, node) => sum + of[node]!, 0) / nodes.length;

/**
 * Orders the nodes of each layer so that edges cross less: 4 barycenter sweeps (down, up, down, up), each of which sorts a
 * layer by the mean position of its nodes' neighbors on the side the sweep comes from. Ties keep source order.
 */
export function orderLayers(layers: readonly (readonly number[])[], { before, after }: FlowNeighbors): number[][] {
  const order = layers.map(nodes => [...nodes]);
  const position: number[] = [];
  const place = (nodes: readonly number[]) => nodes.forEach((node, i) => { position[node] = i; });
  order.forEach(place);
  const sweep = (nodes: number[], neighbors: readonly (readonly number[])[]) => {
    // A node without neighbors on this side keeps its position as its key.
    const key = new Map(nodes.map(node => [node, neighbors[node]!.length ? mean(neighbors[node]!, position) : position[node]!]));
    nodes.sort((a, b) => key.get(a)! - key.get(b)! || a - b);
    place(nodes);
  };
  const down = order.slice(1), up = order.slice(0, -1).reverse();
  for (let pass = 0; pass < 2; pass++) {
    for (const nodes of down) sweep(nodes, before);
    for (const nodes of up) sweep(nodes, after);
  }
  return order;
}

/**
 * The slot of each node in a grid of `width` slots: the one nearest the mean of the slots before it (centered when it has
 * none) that keeps the order and leaves room for the rest of the layer.
 */
export function nodeSlots(order: readonly (readonly number[])[], { before }: FlowNeighbors, width: number): number[] {
  const slot: number[] = [];
  for (const nodes of order) {
    let previous = -1;
    nodes.forEach((node, i) => {
      const wanted = before[node]!.length ? Math.round(mean(before[node]!, slot)) : Math.floor((width - nodes.length) / 2) + i;
      slot[node] = previous = Math.min(Math.max(wanted, previous + 1), width - nodes.length + i);
    });
  }
  return slot;
}
