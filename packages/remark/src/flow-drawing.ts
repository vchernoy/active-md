import { isBackEdge, type FlowEdgeCells, type FlowSize } from './flow-attributes.js';
import { flowGrid } from './flow-grid.js';
import { flowPorts } from './flow-ports.js';
import { backRoute, forwardRoute, isLoop, type FlowPoint } from './flow-routes.js';
import type { FlowDirection } from './flow-syntax.js';
import { round3 } from './rounding.js';

export type FlowEdgeShape = { line: string; head: string; back: boolean; on: boolean };
export type FlowGeometry = { width: number; height: number; edges: FlowEdgeShape[] };

/**
 * Edge paths in em, on the same grid as the HTML nodes (one SVG unit is 1em, so arrowheads keep their shape).
 * Every line starts at its source's center (under the opaque node) and ends at the target's border.
 */
export function flowGeometry(size: FlowSize, edges: readonly FlowEdgeCells[], direction: FlowDirection): FlowGeometry {
  const grid = flowGrid(size, direction);
  const ports = flowPorts(edges, size.width);
  const lanes = backLanes(edges);
  const shapes = edges.map((e, i): FlowEdgeShape => {
    const back = isBackEdge(e);
    const route = back ? backRoute(e, grid, lanes[i]!) : forwardRoute(e, grid, size.width, { out: ports.out[i]!, in: ports.in[i]! });
    return { ...arrow(route, direction), back, on: e.on };
  });
  const along = round3(grid.along), across = round3(grid.across + grid.metrics.margin);
  return direction === 'right' ? { width: along, height: across, edges: shapes } : { width: across, height: along, edges: shapes };
}

/** The lanes of the edges that go back: five beside each other in the margin, taken in turn. Loops take none. */
function backLanes(edges: readonly FlowEdgeCells[]): number[] {
  let taken = 0;
  return edges.map(e => (isBackEdge(e) && !isLoop(e) ? taken++ % 5 : 0));
}

/** The line along a route and its arrowhead: 0.6em long and 0.7em wide, along the last segment; the line stops at its base. */
function arrow(route: readonly FlowPoint[], direction: FlowDirection): { line: string; head: string } {
  const [pu, pv] = route[route.length - 2]!;
  const [tu, tv] = route[route.length - 1]!;
  const length = Math.hypot(tu - pu, tv - pv) || 1;
  const du = (tu - pu) / length, dv = (tv - pv) / length;
  const bu = tu - du * 0.6, bv = tv - dv * 0.6;
  const xy = ([u, v]: FlowPoint) => (direction === 'right' ? `${round3(u)} ${round3(v)}` : `${round3(v)} ${round3(u)}`);
  const line: FlowPoint[] = [...route.slice(0, -1), [bu, bv]];
  return {
    line: 'M' + line.map(xy).join('L'),
    head: `M${xy([tu, tv])}L${xy([bu - dv * 0.35, bv + du * 0.35])}L${xy([bu + dv * 0.35, bv - du * 0.35])}Z`,
  };
}

/** The edges' SVG for the server render: only numbers and fixed class names. */
export function flowSvg(size: FlowSize, edges: readonly FlowEdgeCells[], direction: FlowDirection): string {
  const g = flowGeometry(size, edges, direction);
  const parts = g.edges.map(e => `<g class="active-flow-edge${e.back ? ' active-flow-back' : ''}${e.on ? ' active-flow-on' : ''}"><path class="active-flow-line" d="${e.line}"></path><path class="active-flow-head" d="${e.head}"></path></g>`);
  return `<svg class="active-flow-svg" viewBox="0 0 ${g.width} ${g.height}" width="${g.width}em" height="${g.height}em" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
