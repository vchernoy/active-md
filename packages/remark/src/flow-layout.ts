import { backEdges, flowNeighbors, longestPaths, type FlowLink } from './flow-layers.js';
import { nodeSlots, orderLayers } from './flow-slots.js';
import { MAX_FLOW_LAYERS, MAX_FLOW_WIDTH } from './flow-syntax.js';

/** A node's place: its layer (0-based, along the flow) and slot within the layer (0-based). */
export type FlowCell = { layer: number; slot: number };

export type FlowLayout =
  | { kind: 'ok'; layers: number; width: number; cells: FlowCell[]; back: boolean[] }
  | { kind: 'error'; node: number; message: string };

/**
 * Lays out a graph of `count` nodes (in source order) and edges between their indexes. Edges that go back don't count: a
 * node's layer is its longest-path distance from a source over the others, and its slot follows the nodes before it.
 * Work is O(sweeps × (nodes + edges) × log nodes) with both bounded by the limits of a flowchart.
 */
export function flowLayout(count: number, edges: readonly FlowLink[]): FlowLayout {
  const back = backEdges(count, edges);
  const neighbors = flowNeighbors(count, edges.filter((_, i) => !back[i]));
  const layer = longestPaths(neighbors);
  // A longest path passes through every lower layer, so some node sits exactly on the first layer too many.
  const tooDeep = layer.indexOf(MAX_FLOW_LAYERS);
  if (tooDeep >= 0) return { kind: 'error', node: tooDeep, message: `a flow can have at most ${MAX_FLOW_LAYERS} layers (the longest path is too long)` };
  const layers: number[][] = Array.from({ length: Math.max(0, ...layer) + 1 }, () => []);
  for (const [node, l] of layer.entries()) {
    if (layers[l]!.length >= MAX_FLOW_WIDTH) return { kind: 'error', node, message: `a flow layer can have at most ${MAX_FLOW_WIDTH} nodes` };
    layers[l]!.push(node);
  }
  const width = Math.max(...layers.map(nodes => nodes.length));
  const slot = nodeSlots(orderLayers(layers, neighbors), neighbors, width);
  return { kind: 'ok', layers: layers.length, width, cells: layer.map((l, node) => ({ layer: l, slot: slot[node]! })), back };
}
