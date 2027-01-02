import { isBackEdge, type FlowEdgeCells } from './flow-attributes.js';

/** Whether an edge passes layers on its way, which it does in the gap beside its source's slot. */
export const skipsLayers = (e: FlowEdgeCells) => e.toLayer > e.fromLayer + 1;
/** That gap is after the slot, or before it in the last of several slots. */
export const passesBefore = (e: FlowEdgeCells, width: number) => e.fromSlot > 0 && e.fromSlot >= width - 1;

/**
 * Ports, in eighths of a node's side (1–7): where each forward edge leaves its source and enters its target.
 * Outgoing edges are spread along the source's side in the order they head off (their target's slot, or for
 * an edge that skips layers, the side of its lane); incoming edges along the target's side in the order they
 * arrive from (the source's port, or the lane), so edges cross less. Back edges use the node's end side (0).
 */
export function flowPorts(edges: readonly FlowEdgeCells[], width: number): { out: number[]; in: number[] } {
  /** Where an edge that skips layers runs, in slots. */
  const lane = (e: FlowEdgeCells) => (passesBefore(e, width) ? e.fromSlot - 0.1 : e.fromSlot + 0.9);
  const out = spread(edges, e => `${e.fromLayer} ${e.fromSlot}`, e => (skipsLayers(e) ? lane(e) : e.toSlot + 0.5));
  const into = spread(edges, e => `${e.toLayer} ${e.toSlot}`, (e, i) => (skipsLayers(e) ? lane(e) : e.fromSlot + (out[i]! / 8) * 0.75));
  return { out, in: into };
}

/** Gives the forward edges at each side (`sideOf`) their ports there, evenly, in the order of `place`; ties keep source order. */
function spread(edges: readonly FlowEdgeCells[], sideOf: (e: FlowEdgeCells) => string, place: (e: FlowEdgeCells, index: number) => number): number[] {
  const ports = edges.map(() => 0);
  const sides = new Map<string, number[]>();
  edges.forEach((e, i) => {
    if (isBackEdge(e)) return;
    const side = sides.get(sideOf(e));
    if (side) side.push(i);
    else sides.set(sideOf(e), [i]);
  });
  for (const side of sides.values()) {
    side.sort((a, b) => place(edges[a]!, a) - place(edges[b]!, b) || a - b);
    side.forEach((edge, i) => { ports[edge] = Math.min(7, Math.max(1, Math.round((8 * (i + 0.5)) / side.length))); });
  }
  return ports;
}
