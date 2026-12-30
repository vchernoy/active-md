import type { createSession, Diagnostic, Format, ScalarResult, Result } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { Paragraph, Root, RootContent } from 'mdast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import type { NumberResult } from './chart.js';
import { labelSource } from './plugin-helpers.js';
import { blockSpaceHint, scanPlaceholders } from './tex.js';
import { numericBinding } from './numeric-binding.js';
import { FLOW_DIRECTIONS, FLOW_ID, FLOW_SHAPES, MAX_FLOW_EDGES, MAX_FLOW_LABEL, MAX_FLOW_NODES, MAX_FLOW_PLACEHOLDERS, flowEdgesAttribute, flowLayout, flowPorts, type FlowDirection, type FlowEdgeCells, type FlowShape } from './flow.js';

/** The flow renderer's explicit dependencies; the label budget is shared with every other family. */
export type FlowContext = {
  file: VFile;
  session: ReturnType<typeof createSession>;
  limits: { labelExpressions: number };
  showsMissing: { readonly missing: true };
  at: (node: { position?: { start: { line: number; column: number } } | undefined }) => { line: number; column: number } | undefined;
  report: (d: Pick<Diagnostic, 'message' | 'severity'>, place: { line: number; column: number } | undefined) => void;
  isVisible: (node: object) => boolean;
  controlLabel: (node: TextDirective | LeafDirective | ContainerDirective | Paragraph) => string;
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
  const fail = (message: string, where: { position?: Root['position'] } = node): void => {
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
  type Part = string | { expression: string; spec: string | undefined; format: Format; result: NumberResult };
  type Active = { expression: string; on: boolean } | undefined;
  const nodes: { id: string; shape: FlowShape; label: Part[]; active: Active; source: RootContent }[] = [];
  const edges: { from: string; to: string; label: Part[]; active: Active; source: RootContent }[] = [];
  const ids = new Map<string, number>();
  /** Plain text with up to MAX_FLOW_PLACEHOLDERS {{expr | format}} placeholders; a string is a problem. */
  const parseLabel = (child: LeafDirective): Part[] | string => {
    const source = labelSource(child, ctx.file).trim();
    if (source.length > MAX_FLOW_LABEL) return `a label can be at most ${MAX_FLOW_LABEL} characters`;
    const parts: Part[] = [];
    // \{{ is a literal {{, as in control labels; placeholders may hold Calc blocks (#217).
    const scan = scanPlaceholders(source, { escapes: true });
    if (scan.unclosed !== undefined) return 'unclosed {{ in a label';
    if (scan.malformed !== undefined) return 'malformed {{…}} in a label: inner braces must form a Calc block, as in {{ { y = 2; y } }}';
    for (const piece of scan.parts) {
      if (typeof piece === 'string') { parts.push(piece); continue; }
      if (parts.filter(p => typeof p !== 'string').length >= MAX_FLOW_PLACEHOLDERS) return `a label can have at most ${MAX_FLOW_PLACEHOLDERS} {{…}} placeholders`;
      // Flow placeholders share the document's budget of 256 label expressions.
      if (++ctx.limits.labelExpressions > 256) return 'document exceeds 256 label expressions';
      const inner = piece.source.trim();
      if (!inner) return 'malformed {{…}} in a label';
      const binding = numericBinding(inner);
      if (binding.problem) return `in {{${inner}}}: ${binding.problem}`;
      const compiled = ctx.session.compile(binding.expression, 'value', undefined, ctx.showsMissing);
      const diagnostic = compiled.diagnostics[0];
      if (diagnostic) return `in {{${inner}}}: ${diagnostic.message}${blockSpaceHint(source, piece)}`;
      const spec = inner.includes('|') ? inner.slice(inner.indexOf('|') + 1).trim() : undefined;
      parts.push({ expression: binding.expression, spec, format: binding.format ?? { kind: 'auto' }, result: shown ? compiled.evaluate() : { kind: 'value', value: 0 } });
    }
    return parts;
  };
  /** active=expr: compiled now; evaluated only when the flow is shown. A string is a problem. */
  const parseActive = (raw: string | null | undefined, child: LeafDirective, what: string): Active | string => {
    if (raw === undefined) return undefined;
    const expression = (raw ?? '').trim();
    if (!expression) return 'active= needs a calc expression';
    const compiled = ctx.session.compile(expression, 'value');
    const diagnostic = compiled.diagnostics[0];
    if (diagnostic) return `active: ${diagnostic.message}`;
    const result: Result = shown ? compiled.evaluate() : { kind: 'value', value: 0 };
    // An evaluation error leaves the item unhighlighted, with a positioned diagnostic.
    if (result.kind === 'error' && shown) ctx.report({ message: `${what} active: ${result.message}`, severity: 'error' }, ctx.at(child));
    return { expression, on: result.kind === 'value' && result.value !== 0 };
  };
  for (const child of node.children.slice(1)) {
    if (child.type === 'leafDirective' && child.name === 'node') {
      const a = child.attributes ?? {};
      if (nodes.length >= MAX_FLOW_NODES) return fail(`a flow can have at most ${MAX_FLOW_NODES} nodes`, child);
      if (Object.keys(a).some(key => !['id', 'shape', 'active'].includes(key))) return fail('a node accepts only id, shape and active', child);
      const id = (a.id ?? '').trim();
      if (!FLOW_ID.test(id)) return fail('a node needs id= of a lowercase letter, then up to 31 lowercase letters, digits, _ or -', child);
      if (ids.has(id)) return fail(`duplicate node id "${id}"`, child);
      const shape = (a.shape ?? 'box') as FlowShape;
      if (!FLOW_SHAPES.includes(shape)) return fail(`unknown shape "${a.shape ?? ''}" (use box, round or diamond)`, child);
      const parsed = parseLabel(child);
      if (typeof parsed === 'string') return fail(`node "${id}": ${parsed}`, child);
      if (!parsed.length) return fail(`node "${id}" needs a nonempty bracket label`, child);
      const active = parseActive(a.active, child, `node "${id}"`);
      if (typeof active === 'string') return fail(`node "${id}": ${active}`, child);
      ids.set(id, nodes.length);
      nodes.push({ id, shape, label: parsed, active, source: child });
    } else if (child.type === 'leafDirective' && child.name === 'edge') {
      const a = child.attributes ?? {};
      if (edges.length >= MAX_FLOW_EDGES) return fail(`a flow can have at most ${MAX_FLOW_EDGES} edges`, child);
      if (Object.keys(a).some(key => !['from', 'to', 'active'].includes(key))) return fail('an edge accepts only from, to and active', child);
      const from = (a.from ?? '').trim(), to = (a.to ?? '').trim();
      if (!from || !to) return fail('an edge needs from= and to= naming node ids', child);
      const parsed = parseLabel(child);
      if (typeof parsed === 'string') return fail(`edge ${from} → ${to}: ${parsed}`, child);
      const active = parseActive(a.active, child, `edge ${from} → ${to}`);
      if (typeof active === 'string') return fail(`edge ${from} → ${to}: ${active}`, child);
      edges.push({ from, to, label: parsed, active, source: child });
    } else {
      return fail('flow children must be ::node[Label]{id=…} or ::edge[Label]{from=… to=…}', child);
    }
  }
  if (!nodes.length) return fail('flow needs at least one ::node[Label]{id=…}');
  for (const edge of edges) {
    const unknown = [edge.from, edge.to].find(id => !ids.has(id));
    if (unknown !== undefined) return fail(`edge ${edge.from} → ${edge.to}: unknown node id "${unknown}"`, edge.source);
  }
  const layout = flowLayout(nodes.length, edges.map(e => ({ from: ids.get(e.from)!, to: ids.get(e.to)! })));
  if (layout.kind === 'error') return fail(layout.message, nodes[layout.node]!.source);
  const cells: FlowEdgeCells[] = edges.map(e => {
    const from = layout.cells[ids.get(e.from)!]!, to = layout.cells[ids.get(e.to)!]!;
    return { fromLayer: from.layer, fromSlot: from.slot, toLayer: to.layer, toSlot: to.slot, shape: FLOW_SHAPES.indexOf(nodes[ids.get(e.to)!]!.shape), on: e.active?.on ?? false };
  });
  const ports = flowPorts(cells, layout.width);

  const text = (value: string): ElementContent => ({ type: 'text', value });
  const span = (className: string[], children: ElementContent[], extra: Record<string, string> = {}): ElementContent =>
    ({ type: 'element', tagName: 'span', properties: { className, ...extra }, children });
  // Each placeholder is the markup :value uses, so the runtime's value views update it.
  const labelContent = (parts: Part[]): ElementContent[] => parts.map(part => typeof part === 'string' ? text(part) : span(
    ['active-value', ...(part.result.kind === 'error' ? ['active-error'] : [])],
    [text(shown ? ctx.show(part.result, part.format) : '')],
    { dataActiveValue: part.expression, ...(part.spec ? { dataActiveFormat: part.spec } : {}) },
  ));
  const onClass = (active: Active) => (active?.on ? ['active-flow-on'] : []);
  const onData = (active: Active): Record<string, string> => (active ? { dataActiveFlowOn: active.expression } : {});
  const current = (active: Active): ElementContent[] => (active ? [span(['active-flow-current'], [text(' (current)')])] : []);

  const grid: ElementContent[] = nodes.map((n, i) => {
    const cell = layout.cells[i]!;
    return {
      type: 'element', tagName: 'div',
      properties: { className: ['active-flow-node', `active-flow-r${cell.layer + 1}`, `active-flow-c${cell.slot + 1}`, `active-flow-${n.shape}`, ...onClass(n.active)], ...onData(n.active) },
      children: [span(['active-flow-text'], labelContent(n.label))],
    };
  });
  // Edge labels sit beside the edge where it leaves its source: in the gap after the source's layer, at the
  // port's side (forward edges), or in the gap after the source's slot (back edges).
  edges.forEach((e, i) => {
    if (!e.label.length) return;
    const c = cells[i]!;
    const place = c.toLayer > c.fromLayer
      ? [`active-flow-g${c.fromLayer + 1}`, `active-flow-c${c.fromSlot + 1}`, `active-flow-p${ports.out[i]}`]
      : [`active-flow-r${c.fromLayer + 1}`, `active-flow-s${c.fromSlot + 1}`, 'active-flow-back-label'];
    grid.push(span(['active-flow-label', ...place, ...onClass(e.active)], labelContent(e.label), { ...onData(e.active), dataActiveFlowEdge: String(i) }));
  });
  // The text alternative: one item per node, then its outgoing edges ("label: target").
  const steps: ElementContent[] = nodes.map((n, i) => {
    const outgoing = edges.map((e, j) => [e, j] as const).filter(([e]) => ids.get(e.from) === i);
    const children: ElementContent[] = [...labelContent(n.label), ...current(n.active)];
    outgoing.forEach(([e, j], k) => {
      children.push(text(k === 0 ? ' → ' : '; '));
      const target = nodes[ids.get(e.to)!]!;
      children.push(span(['active-flow-step', ...onClass(e.active)], [
        ...(e.label.length ? [...labelContent(e.label), text(': ')] : []), ...labelContent(target.label), ...current(e.active),
      ], { ...onData(e.active), dataActiveFlowEdge: String(j) }));
    });
    return { type: 'element', tagName: 'li', properties: { className: ['active-flow-step', ...onClass(n.active)], ...onData(n.active) }, children };
  });
  node.children = [];
  node.data = {
    hName: 'figure',
    hProperties: {
      className: ['active-chart', 'active-flow', ...(direction === 'right' ? ['active-flow-right'] : [])], dataActiveChart: 'flow',
      ...(direction === 'right' ? { dataActiveFlowDirection: 'right' } : {}),
      // Numbers only, for the edges' SVG (added after sanitizing, or drawn by the runtime).
      dataActiveFlowSize: `${layout.layers} ${layout.width}`,
      dataActiveFlowEdges: flowEdgesAttribute(cells),
    },
    hChildren: [
      { type: 'element', tagName: 'figcaption', properties: { className: ['active-chart-title'] }, children: [text(title)] },
      // Scrolls sideways inside itself on narrow screens; the page never does.
      { type: 'element', tagName: 'div', properties: { className: ['active-flow-scroll'] }, children: [
        { type: 'element', tagName: 'div', properties: { className: ['active-flow-grid'], role: 'img', ariaLabel: `Flowchart: ${title}` }, children: grid },
      ] },
      { type: 'element', tagName: 'ul', properties: { className: ['active-flow-steps', 'active-visually-hidden'], role: 'list', ariaLabel: `Flowchart steps: ${title}` }, children: steps },
    ],
  };
}

