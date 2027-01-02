import type { Result } from '@vchernoy/calc';
import type { RootContent } from 'mdast';
import type { LeafDirective } from 'mdast-util-directive';
import type { DirectiveBaseContext } from './directive-context.js';
import { readFlowLabel, type FlowLabel, type FlowLabelContext } from './flow-labels.js';
import { FLOW_ID, FLOW_SHAPES, MAX_FLOW_EDGES, MAX_FLOW_NODES, type FlowShape } from './flow-syntax.js';

/** An active= condition, which highlights a node or an edge while it is true. */
export type FlowActive = { expression: string; on: boolean };
export type FlowNode = { shape: FlowShape; label: FlowLabel; active: FlowActive | undefined; source: LeafDirective };
/** `from` and `to` are indexes of nodes. */
export type FlowEdge = { from: number; to: number; label: FlowLabel; active: FlowActive | undefined };
export type FlowGraph = { nodes: FlowNode[]; edges: FlowEdge[] };
/** Why a flow can't be rendered. `where`: the line with the problem; without it, the problem is the flow's. */
export type FlowProblem = { problem: string; where?: RootContent };
type GraphContext = FlowLabelContext & Pick<DirectiveBaseContext, 'at' | 'report'>;

/** Reads the ::node and ::edge lines of a flow. An edge may name a node that comes after it. */
export function readFlowGraph(lines: readonly RootContent[], shown: boolean, ctx: GraphContext): FlowGraph | FlowProblem {
  const nodes: FlowNode[] = [];
  const edges: (Omit<FlowEdge, 'from' | 'to'> & EdgeEnds & { source: LeafDirective })[] = [];
  const ids = new Map<string, number>();
  for (const line of lines) {
    if (line.type === 'leafDirective' && line.name === 'node') {
      if (nodes.length >= MAX_FLOW_NODES) return { problem: `a flow can have at most ${MAX_FLOW_NODES} nodes`, where: line };
      const options = readNodeOptions(line, ids);
      if (typeof options === 'string') return { problem: options, where: line };
      const name = `node "${options.id}"`;
      const label = readFlowLabel(line, shown, ctx);
      if (typeof label === 'string') return { problem: `${name}: ${label}`, where: line };
      if (!label.length) return { problem: `${name} needs a nonempty bracket label`, where: line };
      const active = readActive(line, name, shown, ctx);
      if (typeof active === 'string') return { problem: `${name}: ${active}`, where: line };
      ids.set(options.id, nodes.length);
      nodes.push({ shape: options.shape, label, active, source: line });
    } else if (line.type === 'leafDirective' && line.name === 'edge') {
      if (edges.length >= MAX_FLOW_EDGES) return { problem: `a flow can have at most ${MAX_FLOW_EDGES} edges`, where: line };
      const ends = readEdgeEnds(line);
      if (typeof ends === 'string') return { problem: ends, where: line };
      const name = edgeName(ends);
      const label = readFlowLabel(line, shown, ctx);
      if (typeof label === 'string') return { problem: `${name}: ${label}`, where: line };
      const active = readActive(line, name, shown, ctx);
      if (typeof active === 'string') return { problem: `${name}: ${active}`, where: line };
      edges.push({ ...ends, label, active, source: line });
    } else {
      return { problem: 'flow children must be ::node[Label]{id=…} or ::edge[Label]{from=… to=…}', where: line };
    }
  }
  if (!nodes.length) return { problem: 'flow needs at least one ::node[Label]{id=…}' };
  for (const edge of edges) {
    const unknown = [edge.from, edge.to].find(id => !ids.has(id));
    if (unknown !== undefined) return { problem: `${edgeName(edge)}: unknown node id "${unknown}"`, where: edge.source };
  }
  return { nodes, edges: edges.map(({ from, to, label, active }) => ({ from: ids.get(from)!, to: ids.get(to)!, label, active })) };
}

function readNodeOptions(node: LeafDirective, ids: ReadonlyMap<string, number>): { id: string; shape: FlowShape } | string {
  const attrs = node.attributes ?? {};
  if (Object.keys(attrs).some(key => !['id', 'shape', 'active'].includes(key))) return 'a node accepts only id, shape and active';
  const id = (attrs.id ?? '').trim();
  if (!FLOW_ID.test(id)) return 'a node needs id= of a lowercase letter, then up to 31 lowercase letters, digits, _ or -';
  if (ids.has(id)) return `duplicate node id "${id}"`;
  const shape = (attrs.shape ?? 'box') as FlowShape;
  return FLOW_SHAPES.includes(shape) ? { id, shape } : `unknown shape "${attrs.shape ?? ''}" (use box, round or diamond)`;
}

/** The node ids that an edge was written with. */
type EdgeEnds = { from: string; to: string };
const edgeName = ({ from, to }: EdgeEnds) => `edge ${from} → ${to}`;

function readEdgeEnds(edge: LeafDirective): EdgeEnds | string {
  const attrs = edge.attributes ?? {};
  if (Object.keys(attrs).some(key => !['from', 'to', 'active'].includes(key))) return 'an edge accepts only from, to and active';
  const from = (attrs.from ?? '').trim(), to = (attrs.to ?? '').trim();
  return from && to ? { from, to } : 'an edge needs from= and to= naming node ids';
}

/** active=expr: compiled now; evaluated only when the flow is shown. A string is a problem. */
function readActive(line: LeafDirective, name: string, shown: boolean, ctx: GraphContext): FlowActive | string | undefined {
  const raw = line.attributes?.active;
  if (raw === undefined) return undefined;
  const expression = (raw ?? '').trim();
  if (!expression) return 'active= needs a calc expression';
  const compiled = ctx.session.compile(expression, 'value');
  const diagnostic = compiled.diagnostics[0];
  if (diagnostic) return `active: ${diagnostic.message}`;
  const result: Result = shown ? compiled.evaluate() : { kind: 'value', value: 0 };
  // An evaluation error leaves the item unhighlighted, with a positioned diagnostic.
  if (result.kind === 'error') ctx.report({ message: `${name} active: ${result.message}`, severity: 'error' }, ctx.at(line));
  return { expression, on: result.kind === 'value' && result.value !== 0 };
}
