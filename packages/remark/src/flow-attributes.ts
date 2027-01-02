import { MAX_FLOW_EDGES, MAX_FLOW_LAYERS, MAX_FLOW_WIDTH } from './flow-syntax.js';

/** The grid of a laid out flow: its layers, and the slots of each layer. */
export type FlowSize = { layers: number; width: number };

/**
 * An edge between grid cells, as the figure's `data-active-flow-edges` carries it: source layer and slot,
 * target layer and slot, the target's shape (0 box, 1 round, 2 diamond) and whether it is highlighted (0 or 1).
 * It is a back edge when the target's layer is not after the source's.
 */
export type FlowEdgeCells = { fromLayer: number; fromSlot: number; toLayer: number; toSlot: number; shape: number; on: boolean };

export const isBackEdge = (e: FlowEdgeCells) => e.toLayer <= e.fromLayer;

export function flowEdgesAttribute(edges: readonly FlowEdgeCells[]): string {
  return edges.map(e => [e.fromLayer, e.fromSlot, e.toLayer, e.toSlot, e.shape, e.on ? 1 : 0].join(' ')).join(',');
}

/** Parses `data-active-flow-edges` strictly: anything malformed or out of the limits gives undefined. */
export function parseFlowEdges(raw: unknown, size: FlowSize): FlowEdgeCells[] | undefined {
  if (typeof raw !== 'string') return undefined;
  if (raw === '') return [];
  const items = raw.split(',');
  if (items.length > MAX_FLOW_EDGES) return undefined;
  const edges: FlowEdgeCells[] = [];
  for (const item of items) {
    if (!/^\d{1,2}( \d{1,2}){5}$/.test(item)) return undefined;
    const [fromLayer, fromSlot, toLayer, toSlot, shape, on] = item.split(' ').map(Number) as [number, number, number, number, number, number];
    if (fromLayer >= size.layers || toLayer >= size.layers || fromSlot >= size.width || toSlot >= size.width || shape > 2 || on > 1) return undefined;
    edges.push({ fromLayer, fromSlot, toLayer, toSlot, shape, on: on === 1 });
  }
  return edges;
}

/** Parses `data-active-flow-size` ("layers width") strictly. */
export function parseFlowSize(raw: unknown): FlowSize | undefined {
  if (typeof raw !== 'string' || !/^\d{1,2} \d{1,2}$/.test(raw)) return undefined;
  const [layers, width] = raw.split(' ').map(Number) as [number, number];
  return layers >= 1 && layers <= MAX_FLOW_LAYERS && width >= 1 && width <= MAX_FLOW_WIDTH ? { layers, width } : undefined;
}
