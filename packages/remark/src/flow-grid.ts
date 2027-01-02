import type { FlowSize } from './flow-attributes.js';
import type { FlowDirection } from './flow-syntax.js';

/** Grid metrics in em: node size along the flow (A) and across it (B), and the gaps between layers and slots. */
export function flowMetrics(direction: FlowDirection) {
  return direction === 'right'
    ? { along: 10, across: 4, layerGap: 5, slotGap: 2, margin: 3 }
    : { along: 4, across: 10, layerGap: 3, slotGap: 3, margin: 3 };
}
export type FlowMetrics = ReturnType<typeof flowMetrics>;

/** Where a layer is along the flow, or a slot across it, in em. */
export type FlowBand = { start: number; center: number; end: number };
/** The same grid as the HTML nodes have: its bands, and its length along the flow and across it without the margin. */
export type FlowGrid = { metrics: FlowMetrics; layer: (index: number) => FlowBand; slot: (index: number) => FlowBand; along: number; across: number };

export function flowGrid(size: FlowSize, direction: FlowDirection): FlowGrid {
  const metrics = flowMetrics(direction);
  const { along, across, layerGap, slotGap } = metrics;
  const band = (index: number, length: number, gap: number): FlowBand => {
    const start = index * (length + gap);
    return { start, center: start + length / 2, end: start + length };
  };
  return {
    metrics,
    layer: index => band(index, along, layerGap),
    slot: index => band(index, across, slotGap),
    along: size.layers * along + (size.layers - 1) * layerGap,
    across: size.width * across + (size.width - 1) * slotGap,
  };
}
