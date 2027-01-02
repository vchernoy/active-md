import type { Format, ScalarResult } from '@vchernoy/calc';
import type { ContainerDirective } from 'mdast-util-directive';
import type { ControlLabelFn, DirectiveBaseContext, NodePosition } from './directive-context.js';
import { flowFigure } from './flow-figure.js';
import { readFlowGraph } from './flow-graph.js';
import { flowLabelContent, type FlowLabelContext } from './flow-labels.js';
import { flowLayout } from './flow-layout.js';
import { FLOW_DIRECTIONS, type FlowDirection } from './flow-syntax.js';

/** The flow renderer's explicit dependencies; the label budget is shared with every other family. */
export type FlowContext = DirectiveBaseContext & FlowLabelContext & {
  controlLabel: ControlLabelFn;
  show: (result: ScalarResult, format: Format) => string;
};

/**
 * :::flow[Title]{direction=down|right} with ::node[Label]{id=… shape=… active=expr} and
 * ::edge[Label]{from=… to=… active=expr} children (#162). Nodes are HTML placed on a CSS grid by fixed
 * classes; the edges are one SVG added after sanitizing from numbers only. A visually hidden list
 * (one item per node with its outgoing edges) is the text alternative. Labels are plain text with live
 * {{expr | format}} placeholders, rendered like :value; active= toggles the active-flow-on class.
 */
export function renderFlow(node: ContainerDirective, ctx: FlowContext): void {
  const attrs = node.attributes ?? {};
  const shown = ctx.isVisible(node);
  const fail = (message: string, where: NodePosition = node): void => {
    if (shown) ctx.report({ message, severity: 'error' }, ctx.at(where));
    node.children = [];
    node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
  };
  if (Object.keys(attrs).some(key => key !== 'direction')) return fail('flow accepts only direction (down or right)');
  const direction = (attrs.direction ?? 'down') as FlowDirection;
  if (!FLOW_DIRECTIONS.includes(direction)) return fail(`unknown direction "${attrs.direction ?? ''}" (use down or right)`);
  const label = node.children[0];
  const hasTitle = label?.type === 'paragraph' && label.data?.directiveLabel;
  const title = hasTitle ? ctx.controlLabel(label).trim() : '';
  if (!title) return fail('flow needs a nonempty bracket title, e.g. :::flow[Loan decision]');
  const graph = readFlowGraph(node.children.slice(1), shown, ctx);
  if ('problem' in graph) return fail(graph.problem, graph.where);
  const layout = flowLayout(graph.nodes.length, graph.edges);
  if (layout.kind === 'error') return fail(layout.message, graph.nodes[layout.node]!.source);
  node.children = [];
  node.data = flowFigure({ title, direction, graph, layout, content: part => flowLabelContent(part, shown, ctx.show) });
}
