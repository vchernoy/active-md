import type { ElementContent } from 'hast';
import { flowEdgesAttribute, isBackEdge, type FlowEdgeCells } from './flow-attributes.js';
import type { FlowActive, FlowGraph } from './flow-graph.js';
import type { FlowLabel } from './flow-labels.js';
import type { FlowLayout } from './flow-layout.js';
import { flowPorts } from './flow-ports.js';
import { FLOW_SHAPES, type FlowDirection } from './flow-syntax.js';
import { element, span, text, type FigureData } from './hast-nodes.js';

/** A laid out flow. `content` gives the markup of a label; it is called for each place that shows the label. */
export type FlowDrawing = {
  title: string;
  direction: FlowDirection;
  graph: FlowGraph;
  layout: FlowLayout & { kind: 'ok' };
  content: (label: FlowLabel) => ElementContent[];
};
type ActiveItem = { active: FlowActive | undefined };

const onClass = ({ active }: ActiveItem) => (active?.on ? ['active-flow-on'] : []);
const onData = ({ active }: ActiveItem): Record<string, string> => (active ? { dataActiveFlowOn: active.expression } : {});
const current = ({ active }: ActiveItem): ElementContent[] => (active ? [span(['active-flow-current'], ' (current)')] : []);

/** The markup of a flow: the grid, which is a picture, and the list of steps, which is its text alternative. */
export function flowFigure(flow: FlowDrawing): FigureData {
  const { title, direction, layout } = flow;
  const cells = edgeCells(flow);
  return {
    hName: 'figure',
    hProperties: {
      className: ['active-chart', 'active-flow', ...(direction === 'right' ? ['active-flow-right'] : [])], dataActiveChart: 'flow',
      ...(direction === 'right' ? { dataActiveFlowDirection: 'right' } : {}),
      // Numbers only, for the edges' SVG (added after sanitizing, or drawn by the runtime).
      dataActiveFlowSize: `${layout.layers} ${layout.width}`,
      dataActiveFlowEdges: flowEdgesAttribute(cells),
    },
    hChildren: [
      element('figcaption', { className: ['active-chart-title'] }, [text(title)]),
      // Scrolls sideways inside itself on narrow screens; the page never does.
      element('div', { className: ['active-flow-scroll'] }, [
        element('div', { className: ['active-flow-grid'], role: 'img', ariaLabel: `Flowchart: ${title}` }, [...gridNodes(flow), ...edgeLabels(flow, cells)]),
      ]),
      element('ul', { className: ['active-flow-steps', 'active-visually-hidden'], role: 'list', ariaLabel: `Flowchart steps: ${title}` }, steps(flow)),
    ],
  };
}

function edgeCells({ graph: { nodes, edges }, layout }: FlowDrawing): FlowEdgeCells[] {
  return edges.map(edge => {
    const from = layout.cells[edge.from]!, to = layout.cells[edge.to]!;
    return { fromLayer: from.layer, fromSlot: from.slot, toLayer: to.layer, toSlot: to.slot, shape: FLOW_SHAPES.indexOf(nodes[edge.to]!.shape), on: edge.active?.on ?? false };
  });
}

/** The nodes, placed on the CSS grid by fixed classes. */
function gridNodes({ graph, layout, content }: FlowDrawing): ElementContent[] {
  return graph.nodes.map((node, i) => {
    const cell = layout.cells[i]!;
    return element('div', {
      className: ['active-flow-node', `active-flow-r${cell.layer + 1}`, `active-flow-c${cell.slot + 1}`, `active-flow-${node.shape}`, ...onClass(node)], ...onData(node),
    }, [span(['active-flow-text'], content(node.label))]);
  });
}

/**
 * Edge labels sit beside the edge where it leaves its source: in the gap after the source's layer, at the
 * port's side (forward edges), or in the gap after the source's slot (back edges).
 */
function edgeLabels({ graph, layout, content }: FlowDrawing, cells: readonly FlowEdgeCells[]): ElementContent[] {
  const ports = flowPorts(cells, layout.width);
  return graph.edges.flatMap((edge, i) => {
    if (!edge.label.length) return [];
    const cell = cells[i]!;
    const place = isBackEdge(cell)
      ? [`active-flow-r${cell.fromLayer + 1}`, `active-flow-s${cell.fromSlot + 1}`, 'active-flow-back-label']
      : [`active-flow-g${cell.fromLayer + 1}`, `active-flow-c${cell.fromSlot + 1}`, `active-flow-p${ports.out[i]}`];
    return [span(['active-flow-label', ...place, ...onClass(edge)], content(edge.label), { ...onData(edge), dataActiveFlowEdge: String(i) })];
  });
}

/** The text alternative: one item per node, then its outgoing edges ("label: target"). */
function steps({ graph: { nodes, edges }, content }: FlowDrawing): ElementContent[] {
  return nodes.map((node, i) => {
    const outgoing = edges.flatMap((edge, j) => (edge.from === i ? [span(['active-flow-step', ...onClass(edge)], [
      ...(edge.label.length ? [...content(edge.label), text(': ')] : []), ...content(nodes[edge.to]!.label), ...current(edge),
    ], { ...onData(edge), dataActiveFlowEdge: String(j) })] : []));
    return element('li', { className: ['active-flow-step', ...onClass(node)], ...onData(node) }, [
      ...content(node.label), ...current(node), ...outgoing.flatMap((step, k) => [text(k === 0 ? ' → ' : '; '), step]),
    ]);
  });
}
