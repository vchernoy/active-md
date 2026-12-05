/**
 * Flowcharts (#162): shared by the server render and the browser runtime. Pure and bounded: node and
 * edge indexes in, grid cells and SVG geometry out. The SVG is built only from computed numbers and fixed
 * class names, never from document text, so it can be inserted after sanitizing (like the pie and bar SVG).
 */

export const MAX_FLOW_NODES = 40;
export const MAX_FLOW_EDGES = 80;
export const MAX_FLOW_LAYERS = 12;
/** Nodes per layer (the grid's columns, or rows with direction=right). */
export const MAX_FLOW_WIDTH = 8;
export const MAX_FLOW_LABEL = 80;
export const MAX_FLOW_PLACEHOLDERS = 4;
export const FLOW_ID = /^[a-z][a-z0-9_-]{0,31}$/;

export type FlowShape = 'box' | 'round' | 'diamond';
export const FLOW_SHAPES: readonly FlowShape[] = ['box', 'round', 'diamond'];
export type FlowDirection = 'down' | 'right';
export const FLOW_DIRECTIONS: readonly FlowDirection[] = ['down', 'right'];

/** A node's place: its layer (0-based, along the flow) and slot within the layer (0-based). */
export type FlowCell = { layer: number; slot: number };

export type FlowLayout =
  | { kind: 'ok'; layers: number; width: number; cells: FlowCell[]; back: boolean[] }
  | { kind: 'error'; node: number; message: string };

/**
 * Lays out a graph of `count` nodes (in source order) and edges between their indexes.
 * 1. Back edges are found by a depth-first search in source order (roots and edges in source order); they
 *    don't count for layering. A self-loop is a back edge.
 * 2. Each node's layer is its longest-path distance from a source over the remaining edges.
 * 3. Within a layer, nodes start in source order; 4 barycenter sweeps (down, up, down, up) reorder them,
 *    ties keeping source order.
 * 4. Slots: each node goes in the slot nearest the mean of its predecessors' slots (centered when it has
 *    none), keeping the order and fitting the widest layer.
 * Work is O(sweeps × (nodes + edges) × log nodes) with both bounded by the limits above.
 */
export function flowLayout(count: number, edges: readonly { from: number; to: number }[]): FlowLayout {
  const out: number[][] = Array.from({ length: count }, () => []);
  edges.forEach((e, i) => out[e.from]!.push(i));
  // 1. Depth-first search in source order, iterative so no input can deepen the call stack.
  const back = edges.map(() => false);
  const state = new Array<number>(count).fill(0); // 0 new, 1 on the stack, 2 done
  for (let root = 0; root < count; root++) {
    if (state[root] !== 0) continue;
    const stack: { node: number; next: number }[] = [{ node: root, next: 0 }];
    state[root] = 1;
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const edge = out[top.node]![top.next++];
      if (edge === undefined) { state[top.node] = 2; stack.pop(); continue; }
      const to = edges[edge]!.to;
      if (state[to] === 1) back[edge] = true;
      else if (state[to] === 0) { state[to] = 1; stack.push({ node: to, next: 0 }); }
    }
  }
  // 2. Longest path over forward edges, in a topological order taken in source order.
  const forward = edges.filter((_, i) => !back[i]);
  const preds: number[][] = Array.from({ length: count }, () => []);
  const succs: number[][] = Array.from({ length: count }, () => []);
  const indegree = new Array<number>(count).fill(0);
  for (const e of forward) { preds[e.to]!.push(e.from); succs[e.from]!.push(e.to); indegree[e.to]!++; }
  const layer = new Array<number>(count).fill(0);
  const queue: number[] = [];
  for (let i = 0; i < count; i++) if (indegree[i] === 0) queue.push(i);
  for (let head = 0; head < queue.length; head++) {
    const u = queue[head]!;
    for (const v of succs[u]!) {
      layer[v] = Math.max(layer[v]!, layer[u]! + 1);
      if (--indegree[v]! === 0) queue.push(v);
    }
  }
  // A longest path passes through every lower layer, so some node sits exactly on the first layer too many.
  const tooDeep = layer.findIndex(l => l === MAX_FLOW_LAYERS);
  if (tooDeep >= 0) return { kind: 'error', node: tooDeep, message: `a flow can have at most ${MAX_FLOW_LAYERS} layers (the longest path is too long)` };
  const layers = Math.max(0, ...layer) + 1;
  const groups: number[][] = Array.from({ length: layers }, () => []);
  for (let i = 0; i < count; i++) {
    const group = groups[layer[i]!]!;
    if (group.length >= MAX_FLOW_WIDTH) return { kind: 'error', node: i, message: `a flow layer can have at most ${MAX_FLOW_WIDTH} nodes` };
    group.push(i);
  }
  // 3. Barycenter sweeps. A node without neighbors on the swept side keeps its position as its key.
  const pos = new Array<number>(count).fill(0);
  const place = (group: number[]) => group.forEach((v, i) => { pos[v] = i; });
  groups.forEach(place);
  const mean = (list: number[], of: (v: number) => number) => list.reduce((a, v) => a + of(v), 0) / list.length;
  const sweep = (l: number, neighbors: number[][]) => {
    const group = groups[l]!;
    const key = new Map(group.map(v => [v, neighbors[v]!.length ? mean(neighbors[v]!, u => pos[u]!) : pos[v]!]));
    group.sort((a, b) => key.get(a)! - key.get(b)! || a - b);
    place(group);
  };
  for (let pass = 0; pass < 4; pass++) {
    if (pass % 2 === 0) for (let l = 1; l < layers; l++) sweep(l, preds);
    else for (let l = layers - 2; l >= 0; l--) sweep(l, succs);
  }
  // 4. Slots, layer by layer: as near the predecessors as the order allows.
  const width = Math.max(...groups.map(g => g.length));
  const slot = new Array<number>(count).fill(0);
  for (const group of groups) {
    let previous = -1;
    group.forEach((v, i) => {
      const wanted = preds[v]!.length ? Math.round(mean(preds[v]!, u => slot[u]!)) : Math.floor((width - group.length) / 2) + i;
      slot[v] = previous = Math.min(Math.max(wanted, previous + 1), width - group.length + i);
    });
  }
  return { kind: 'ok', layers, width, cells: layer.map((l, i) => ({ layer: l, slot: slot[i]! })), back };
}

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
export function parseFlowEdges(raw: unknown, size: { layers: number; width: number }): FlowEdgeCells[] | undefined {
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
export function parseFlowSize(raw: unknown): { layers: number; width: number } | undefined {
  if (typeof raw !== 'string' || !/^\d{1,2} \d{1,2}$/.test(raw)) return undefined;
  const [layers, width] = raw.split(' ').map(Number) as [number, number];
  return layers >= 1 && layers <= MAX_FLOW_LAYERS && width >= 1 && width <= MAX_FLOW_WIDTH ? { layers, width } : undefined;
}

/**
 * Ports, in eighths of a node's side (1–7): where each forward edge leaves its source and enters its target.
 * Outgoing edges are spread along the source's side in the order they head off (their target's slot, or for
 * an edge that skips layers, the side of its lane); incoming edges along the target's side in the order they
 * arrive from (the source's port, or the lane), so edges cross less. Back edges use the node's end side (0).
 */
export function flowPorts(edges: readonly FlowEdgeCells[], width: number): { out: number[]; in: number[] } {
  const outPort = edges.map(() => 0);
  const inPort = edges.map(() => 0);
  const skips = (e: FlowEdgeCells) => e.toLayer > e.fromLayer + 1;
  /** Where a skipping edge runs, in slots: the gap after its source's slot, or before it in the last slot. */
  const lane = (e: FlowEdgeCells) => (e.fromSlot < width - 1 || e.fromSlot === 0 ? e.fromSlot + 0.9 : e.fromSlot - 0.1);
  const spread = (key: (e: FlowEdgeCells) => string, order: (e: FlowEdgeCells, i: number) => number, into: number[]) => {
    const groups = new Map<string, number[]>();
    edges.forEach((e, i) => {
      if (isBackEdge(e)) return;
      const group = groups.get(key(e));
      if (group) group.push(i);
      else groups.set(key(e), [i]);
    });
    for (const group of groups.values()) {
      group.sort((a, b) => order(edges[a]!, a) - order(edges[b]!, b) || a - b);
      group.forEach((edge, i) => { into[edge] = Math.min(7, Math.max(1, Math.round((8 * (i + 0.5)) / group.length))); });
    }
  };
  spread(e => `${e.fromLayer} ${e.fromSlot}`, e => (skips(e) ? lane(e) : e.toSlot + 0.5), outPort);
  spread(e => `${e.toLayer} ${e.toSlot}`, (e, i) => (skips(e) ? lane(e) : e.fromSlot + (outPort[i]! / 8) * 0.75), inPort);
  return { out: outPort, in: inPort };
}

/** Grid metrics in em: node size along the flow (A) and across it (B), and the gaps between layers and slots. */
export function flowMetrics(direction: FlowDirection) {
  return direction === 'right'
    ? { along: 10, across: 4, layerGap: 5, slotGap: 2, margin: 3 }
    : { along: 4, across: 10, layerGap: 3, slotGap: 3, margin: 3 };
}

export type FlowEdgeShape = { line: string; head: string; back: boolean; on: boolean };
export type FlowGeometry = { width: number; height: number; edges: FlowEdgeShape[] };

const round = (n: number) => {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
};

/**
 * Edge paths in em, on the same grid as the HTML nodes (one SVG unit is 1em, so arrowheads keep their shape).
 * Coordinates are computed along the flow (u) and across it (v), then mapped to x and y by the direction.
 * - An edge to the next layer is straight, or bends once each way in the gap between the layers.
 * - An edge that skips layers runs along the gap beside its source's column.
 * - A back edge leaves its source's end side and runs around the far side of the grid (in the margin).
 * Every line starts at its source's center (under the opaque node) and ends at the target's border.
 */
export function flowGeometry(size: { layers: number; width: number }, edges: readonly FlowEdgeCells[], direction: FlowDirection): FlowGeometry {
  const m = flowMetrics(direction);
  const pitchU = m.along + m.layerGap, pitchV = m.across + m.slotGap;
  const lengthU = size.layers * m.along + (size.layers - 1) * m.layerGap;
  const lengthV = size.width * m.across + (size.width - 1) * m.slotGap;
  const ports = flowPorts(edges, size.width);
  let backs = 0;
  const shapes = edges.map((e, i): FlowEdgeShape => {
    const u0f = e.fromLayer * pitchU, u1f = u0f + m.along, ucf = u0f + m.along / 2;
    const v0f = e.fromSlot * pitchV, v1f = v0f + m.across, vcf = v0f + m.across / 2;
    const u0t = e.toLayer * pitchU, uct = u0t + m.along / 2;
    const v0t = e.toSlot * pitchV, v1t = v0t + m.across;
    let points: [number, number][];
    const back = isBackEdge(e);
    if (back) {
      const self = e.fromLayer === e.toLayer && e.fromSlot === e.toSlot;
      const lane = self ? v1f + 1 : lengthV + 0.5 + (backs++ % 5) * 0.5;
      // Within one layer the line leaves lower than it comes back, so the two halves don't overlap.
      const start = e.fromLayer === e.toLayer ? ucf + m.along * 0.3 : ucf;
      points = [[start, vcf], [start, lane], [uct, lane], [uct, v1t]];
    } else {
      const vs = v0f + (ports.out[i]! * m.across) / 8;
      const fraction = ports.in[i]! / 8;
      const vt = v0t + fraction * m.across;
      const tip = u0t + entry(e.shape, fraction, m.along, m.across);
      const mid = u1f + m.layerGap / 2;
      if (e.toLayer === e.fromLayer + 1) {
        points = vs === vt ? [[ucf, vs], [tip, vt]] : [[ucf, vs], [mid, vs], [mid, vt], [tip, vt]];
      } else {
        const lane = e.fromSlot < size.width - 1 ? v1f + m.slotGap / 2 : e.fromSlot > 0 ? v0f - m.slotGap / 2 : v1f + m.margin / 2;
        // Its last turn is nearer the target than the turns of edges from the layer before, so they don't overlap.
        const before = u0t - m.layerGap * 0.3;
        points = [[ucf, vs], [mid, vs], [mid, lane], [before, lane], [before, vt], [tip, vt]];
      }
    }
    // The arrowhead: 0.6em long and 0.7em wide, along the last segment; the line stops at its base.
    const [pu, pv] = points[points.length - 2]!;
    const [tu, tv] = points[points.length - 1]!;
    const length = Math.hypot(tu - pu, tv - pv) || 1;
    const du = (tu - pu) / length, dv = (tv - pv) / length;
    const bu = tu - du * 0.6, bv = tv - dv * 0.6;
    points[points.length - 1] = [bu, bv];
    const xy = ([u, v]: [number, number]) => (direction === 'right' ? `${round(u)} ${round(v)}` : `${round(v)} ${round(u)}`);
    const line = 'M' + points.map(xy).join('L');
    const head = `M${xy([tu, tv])}L${xy([bu - dv * 0.35, bv + du * 0.35])}L${xy([bu + dv * 0.35, bv - du * 0.35])}Z`;
    return { line, head, back, on: e.on };
  });
  const across = lengthV + m.margin;
  return direction === 'right'
    ? { width: round(lengthU), height: round(across), edges: shapes }
    : { width: round(across), height: round(lengthU), edges: shapes };
}

/** How far into the cell (along the flow) a node's border is, at a port `fraction` of its side. */
function entry(shape: number, fraction: number, along: number, across: number): number {
  if (shape === 2) return (along / 2) * Math.abs(2 * fraction - 1);
  if (shape === 1) {
    // A pill: its ends are half-circles of radius min(along, across) / 2.
    const r = Math.min(along, across) / 2;
    const d = Math.min(fraction, 1 - fraction) * across;
    return d < r ? r - Math.sqrt(r * r - (r - d) * (r - d)) : 0;
  }
  return 0;
}

/** The edges' SVG for the server render: only numbers and fixed class names. */
export function flowSvg(size: { layers: number; width: number }, edges: readonly FlowEdgeCells[], direction: FlowDirection): string {
  const g = flowGeometry(size, edges, direction);
  const parts = g.edges.map(e => `<g class="active-flow-edge${e.back ? ' active-flow-back' : ''}${e.on ? ' active-flow-on' : ''}"><path class="active-flow-line" d="${e.line}"></path><path class="active-flow-head" d="${e.head}"></path></g>`);
  return `<svg class="active-flow-svg" viewBox="0 0 ${g.width} ${g.height}" width="${g.width}em" height="${g.height}em" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
