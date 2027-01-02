import type { FlowEdgeCells } from './flow-attributes.js';
import type { FlowGrid, FlowMetrics } from './flow-grid.js';
import { passesBefore, skipsLayers } from './flow-ports.js';

/** A point in em: along the flow, and across it. */
export type FlowPoint = [along: number, across: number];

/** Whether an edge leads from a node to itself. */
export const isLoop = (e: FlowEdgeCells) => e.fromLayer === e.toLayer && e.fromSlot === e.toSlot;

/**
 * An edge that goes back leaves its source's end side and runs around the far side of the grid, in the margin. `lane`: which
 * of the parallel lines there it takes. A loop needs none: it stays beside its node.
 */
export function backRoute(e: FlowEdgeCells, grid: FlowGrid, lane: number): FlowPoint[] {
  const source = grid.layer(e.fromLayer), slot = grid.slot(e.fromSlot);
  const target = grid.layer(e.toLayer).center;
  const side = isLoop(e) ? slot.end + 1 : grid.across + 0.5 + lane * 0.5;
  // Within one layer the line leaves lower than it comes back, so the two halves don't overlap.
  const start = e.fromLayer === e.toLayer ? source.center + grid.metrics.along * 0.3 : source.center;
  return [[start, slot.center], [start, side], [target, side], [target, grid.slot(e.toSlot).end]];
}

/**
 * An edge to the next layer is straight, or bends once each way in the gap between the layers. An edge that skips layers
 * runs along the gap beside its source's column. `ports`: where it leaves and enters, in eighths of a node's side.
 */
export function forwardRoute(e: FlowEdgeCells, grid: FlowGrid, width: number, ports: { out: number; in: number }): FlowPoint[] {
  const { metrics } = grid;
  const source = grid.layer(e.fromLayer), target = grid.layer(e.toLayer).start;
  const out = grid.slot(e.fromSlot).start + (ports.out * metrics.across) / 8;
  const into = grid.slot(e.toSlot).start + (ports.in / 8) * metrics.across;
  const tip = target + borderDepth(e.shape, ports.in / 8, metrics);
  const bend = source.end + metrics.layerGap / 2;
  if (skipsLayers(e)) {
    const lane = laneBeside(e, grid, width);
    // Its last turn is nearer the target than the turns of edges from the layer before, so they don't overlap.
    const before = target - metrics.layerGap * 0.3;
    return [[source.center, out], [bend, out], [bend, lane], [before, lane], [before, into], [tip, into]];
  }
  return out === into ? [[source.center, out], [tip, into]] : [[source.center, out], [bend, out], [bend, into], [tip, into]];
}

/** The gap beside the source's slot, or the margin when the grid has one slot. */
function laneBeside(e: FlowEdgeCells, { metrics, slot }: FlowGrid, width: number): number {
  const { start, end } = slot(e.fromSlot);
  if (passesBefore(e, width)) return start - metrics.slotGap / 2;
  return end + (e.fromSlot < width - 1 ? metrics.slotGap : metrics.margin) / 2;
}

/** How far into the cell (along the flow) a node's border is, at a port `fraction` of its side. */
function borderDepth(shape: number, fraction: number, { along, across }: FlowMetrics): number {
  if (shape === 2) return (along / 2) * Math.abs(2 * fraction - 1);
  if (shape === 1) {
    // A pill: its ends are half-circles of radius min(along, across) / 2.
    const r = Math.min(along, across) / 2;
    const d = Math.min(fraction, 1 - fraction) * across;
    return d < r ? r - Math.sqrt(r * r - (r - d) * (r - d)) : 0;
  }
  return 0;
}
