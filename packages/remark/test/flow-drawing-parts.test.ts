import { describe, expect, it } from 'vitest';
import type { FlowEdgeCells } from '../src/flow-attributes.js';
import { flowGeometry } from '../src/flow-drawing.js';
import { flowGrid } from '../src/flow-grid.js';
import { backEdges, flowNeighbors, longestPaths } from '../src/flow-layers.js';
import { flowLayout } from '../src/flow-layout.js';
import { flowPorts, passesBefore, skipsLayers } from '../src/flow-ports.js';
import { backRoute, forwardRoute, isLoop } from '../src/flow-routes.js';
import { nodeSlots, orderLayers } from '../src/flow-slots.js';

const links = (pairs: [number, number][]) => pairs.map(([from, to]) => ({ from, to }));
const edge = (fromLayer: number, fromSlot: number, toLayer: number, toSlot: number, shape = 0): FlowEdgeCells => ({ fromLayer, fromSlot, toLayer, toSlot, shape, on: false });

describe('the layers of a flow', () => {
  const back = (count: number, pairs: [number, number][]) => backEdges(count, links(pairs));

  it('leave out each edge that closes a cycle in source order', () => {
    expect(back(3, [[0, 1], [1, 2], [2, 0]])).toEqual([false, false, true]);
    // The search starts at the first node, so of two opposite edges the later node's goes back.
    expect(back(2, [[1, 0], [0, 1]])).toEqual([true, false]);
    expect(back(2, [[0, 0], [0, 1], [0, 1]])).toEqual([true, false, false]);
    // A node that is done is no cycle: two ways lead to node 3, and another root to node 1.
    expect(back(5, [[0, 1], [0, 2], [1, 3], [2, 3], [4, 1]])).toEqual([false, false, false, false, false]);
  });

  it('do not deepen the call stack', () => {
    const count = 20000;
    expect(back(count, Array.from({ length: count }, (_, i) => [i, (i + 1) % count])).lastIndexOf(true)).toBe(count - 1);
  });

  it('are the longest paths, whatever the order of the edges', () => {
    const layer = (count: number, pairs: [number, number][]) => longestPaths(flowNeighbors(count, links(pairs)));
    expect(layer(5, [[0, 3], [0, 1], [1, 2], [2, 3]])).toEqual([0, 1, 2, 3, 0]);
    expect(layer(4, [[2, 3], [1, 2], [0, 1], [0, 3], [0, 3]])).toEqual([0, 1, 2, 3]);
    expect(layer(0, [])).toEqual([]);
  });

  it('have neighbors in the order of the edges, repeated ones too', () => {
    expect(flowNeighbors(3, links([[2, 0], [1, 0], [2, 0]]))).toEqual({ before: [[2, 1, 2], [], []], after: [[], [0], [0, 0]] });
  });
});

describe('the slots of a flow', () => {
  it('follow the neighbors on both sides, and source order in a tie', () => {
    // Node 2 hangs on 1, node 3 on 0: the sweep down swaps them.
    expect(orderLayers([[0, 1], [2, 3]], flowNeighbors(4, links([[1, 2], [0, 3]])))).toEqual([[0, 1], [3, 2]]);
    // Only node 2 leads anywhere, to the first place of the next layer: the sweep up moves it there, after node 0, which ties.
    expect(orderLayers([[0, 1, 2], [3]], flowNeighbors(4, links([[2, 3]])))).toEqual([[0, 2, 1], [3]]);
    // The first sweep up finds 2 and 3 in a tie, in the order that the sweep down gave them, and puts them back.
    expect(orderLayers([[0, 1], [2, 3], [4]], flowNeighbors(5, links([[2, 4], [1, 2], [0, 3]])))).toEqual([[1, 0], [2, 3], [4]]);
    // Only the second pair of sweeps puts node 4 next to node 2.
    expect(orderLayers([[0, 1], [2, 3, 4], [5]], flowNeighbors(6, links([[1, 2], [0, 3], [4, 5], [2, 5]])))).toEqual([[1, 0], [2, 4, 3], [5]]);
    // Without neighbors, the nodes keep their places.
    expect(orderLayers([[2, 1, 0]], flowNeighbors(3, []))).toEqual([[2, 1, 0]]);
  });

  it('do not change the layers they are given', () => {
    const layers = [[0, 1], [2, 3]];
    orderLayers(layers, flowNeighbors(4, links([[1, 2], [0, 3]])));
    expect(layers).toEqual([[0, 1], [2, 3]]);
  });

  it('are near the nodes before, with room for the whole layer', () => {
    const slots = (order: number[][], pairs: [number, number][], width: number) => nodeSlots(order, flowNeighbors(order.flat().length, links(pairs)), width);
    // Centered without anything before; then under it.
    expect(slots([[0], [1]], [[0, 1]], 5)).toEqual([2, 2]);
    expect(slots([[0, 1], [2], [3]], [[1, 2], [0, 3], [1, 3]], 2)).toEqual([0, 1, 1, 1]);
    // Three nodes under the last slot of three, and under the first: they shift to fit.
    expect(slots([[0, 1, 2], [3, 4, 5]], [[2, 3], [2, 4], [2, 5]], 3)).toEqual([0, 1, 2, 0, 1, 2]);
    expect(slots([[0, 1, 2], [3, 4]], [[0, 3], [0, 4]], 3)).toEqual([0, 1, 2, 0, 1]);
  });
});

it('lays out a flow without nodes as one empty layer', () => {
  expect(flowLayout(0, [])).toEqual({ kind: 'ok', layers: 1, width: 0, cells: [], back: [] });
});

it('reports the layers before the nodes in a layer, and the first node in source order that has no room', () => {
  const chain = Array.from({ length: 12 }, (_, i) => ({ from: i + 9, to: i + 10 }));
  expect(flowLayout(22, chain)).toMatchObject({ kind: 'error', node: 21, message: 'a flow can have at most 12 layers (the longest path is too long)' });
  // Nodes 1 to 9 are on the second layer, 10 to 18 on the first with 0: node 9 is the ninth of its layer, before node 17.
  expect(flowLayout(19, Array.from({ length: 9 }, (_, i) => ({ from: 0, to: i + 1 })))).toEqual({ kind: 'error', node: 9, message: 'a flow layer can have at most 8 nodes' });
});

describe('the ports of a flow', () => {
  it('are spread evenly, at most 7 places from 1 to 7', () => {
    const fan = (count: number) => flowPorts(Array.from({ length: count }, (_, i) => edge(0, 0, 1, i)), 8).out;
    expect([fan(1), fan(2), fan(3), fan(8)]).toEqual([[4], [2, 6], [1, 4, 7], [1, 2, 3, 4, 5, 6, 7, 7]]);
    // More edges than ports share them, still from 1 to 7.
    const many = flowPorts(Array.from({ length: 20 }, () => edge(0, 0, 1, 0)), 1).out;
    expect([many[0], many[19], new Set(many).size]).toEqual([1, 7, 7]);
  });

  it('are in the order in which edges arrive, those of a skipping edge by the gap it uses', () => {
    // From slots 1 and 0 of the layer before, and from two layers up through the gap after slot 0, which is between them.
    expect(flowPorts([edge(1, 1, 2, 0), edge(1, 0, 2, 0), edge(0, 0, 2, 0)], 2).in).toEqual([7, 1, 4]);
    // From the last slot the gap is the one before it, left of the target below.
    expect(flowPorts([edge(0, 1, 1, 1), edge(0, 1, 2, 0)], 2).out).toEqual([6, 2]);
    // Two edges that leave one node for the same target keep their order there.
    expect(flowPorts([edge(0, 0, 1, 0), edge(0, 0, 1, 0)], 1)).toEqual({ out: [2, 6], in: [2, 6] });
  });

  it('know the edges that skip a layer and the gap they use', () => {
    expect([edge(0, 0, 1, 0), edge(0, 0, 2, 0), edge(2, 0, 0, 0)].map(skipsLayers)).toEqual([false, true, false]);
    expect([0, 1, 2].map(slot => passesBefore(edge(0, slot, 2, 0), 3))).toEqual([false, false, true]);
    expect(passesBefore(edge(0, 0, 2, 0), 1)).toBe(false);
  });
});

describe('the routes of a flow', () => {
  const grid = flowGrid({ layers: 3, width: 2 }, 'down');
  const ports = { out: 4, in: 4 };

  it('are on the grid of the nodes', () => {
    expect([grid.layer(1), grid.slot(1), grid.along, grid.across]).toEqual([{ start: 7, center: 9, end: 11 }, { start: 13, center: 18, end: 23 }, 18, 23]);
    const right = flowGrid({ layers: 2, width: 3 }, 'right');
    expect([right.layer(1), right.slot(2), right.along, right.across]).toEqual([{ start: 15, center: 20, end: 25 }, { start: 12, center: 14, end: 16 }, 25, 16]);
  });

  it('go straight or bend between the layers', () => {
    expect(forwardRoute(edge(0, 1, 1, 1), grid, 2, ports)).toEqual([[2, 18], [7, 18]]);
    expect(forwardRoute(edge(0, 0, 1, 1), grid, 2, ports)).toEqual([[2, 5], [5.5, 5], [5.5, 18], [7, 18]]);
  });

  it('pass a layer in the gap after the slot, before the last slot, or in the margin of a single one', () => {
    const lane = (slot: number, width: number) => forwardRoute(edge(0, slot, 2, 0), grid, width, ports).slice(2, 4);
    const before = 14 - 0.9;
    expect(lane(0, 2)).toEqual([[5.5, 11.5], [before, 11.5]]);
    expect(lane(1, 2)).toEqual([[5.5, 11.5], [before, 11.5]]);
    expect(lane(1, 3)).toEqual([[5.5, 24.5], [before, 24.5]]);
    expect(lane(0, 1)).toEqual([[5.5, 11.5], [before, 11.5]]);
    const right = flowGrid({ layers: 3, width: 1 }, 'right');
    expect(forwardRoute(edge(0, 0, 2, 0), right, 1, ports)[2]).toEqual([12.5, 5.5]);
  });

  it('end at the border of the target\'s shape', () => {
    const tip = (shape: number, port: number) => forwardRoute(edge(0, 0, 1, 0, shape), grid, 2, { out: 4, in: port }).at(-1)![0] - 7;
    expect([tip(0, 1), tip(1, 4), tip(2, 4)]).toEqual([0, 0, 0]);
    // The corner of a pill is a quarter of a circle of radius 2, from 0.75 to 2 behind its front here.
    expect(tip(1, 1)).toBeCloseTo(2 - Math.sqrt(4 - 0.75 ** 2));
    expect(tip(1, 7)).toBeCloseTo(tip(1, 1));
    expect([tip(2, 1), tip(2, 6)]).toEqual([1.5, 1]);
  });

  it('go back around the far side of the grid, a loop beside its node', () => {
    expect(backRoute(edge(2, 0, 0, 1), grid, 3)).toEqual([[16, 5], [16, 25], [2, 25], [2, 23]]);
    const level = backRoute(edge(1, 0, 1, 1), grid, 0);
    expect([level[0]![0], level[1]]).toEqual([9 + 4 * 0.3, [9 + 4 * 0.3, 23.5]]);
    expect(backRoute(edge(1, 0, 1, 0), grid, 0).slice(1)).toEqual([[9 + 4 * 0.3, 11], [9, 11], [9, 10]]);
    expect([edge(1, 0, 1, 0), edge(1, 0, 1, 1), edge(1, 0, 0, 0)].map(isLoop)).toEqual([true, false, false]);
  });
});

it('gives five edges that go back a lane each, then starts over; loops and other edges take none', () => {
  const edges = [edge(1, 0, 0, 0), edge(1, 0, 1, 0), edge(0, 0, 1, 0), ...Array.from({ length: 5 }, () => edge(1, 0, 0, 0))];
  const { edges: shapes, width } = flowGeometry({ layers: 2, width: 1 }, edges, 'down');
  expect(shapes.filter(s => s.back).map(s => Number(/L([\d.]+) /.exec(s.line)![1]))).toEqual([10.5, 11, 11, 11.5, 12, 12.5, 10.5]);
  expect(width).toBe(13);
});
