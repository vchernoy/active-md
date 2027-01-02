/**
 * Flowcharts (#162): shared by the server render and the browser runtime. Pure and bounded: node and
 * edge indexes in, grid cells and SVG geometry out. The SVG is built only from computed numbers and fixed
 * class names, never from document text, so it can be inserted after sanitizing (like the pie and bar SVG).
 *
 * This is the public entry `@vchernoy/remark-active/flow`; each part has a module of its own.
 */
export { FLOW_DIRECTIONS, FLOW_ID, FLOW_SHAPES, MAX_FLOW_EDGES, MAX_FLOW_LABEL, MAX_FLOW_LAYERS, MAX_FLOW_NODES, MAX_FLOW_PLACEHOLDERS, MAX_FLOW_WIDTH, type FlowDirection, type FlowShape } from './flow-syntax.js';
export { flowLayout, type FlowCell, type FlowLayout } from './flow-layout.js';
export { flowEdgesAttribute, isBackEdge, parseFlowEdges, parseFlowSize, type FlowEdgeCells } from './flow-attributes.js';
export { flowPorts } from './flow-ports.js';
export { flowMetrics } from './flow-grid.js';
export { flowGeometry, flowSvg, type FlowEdgeShape, type FlowGeometry } from './flow-drawing.js';
