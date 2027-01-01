import { createSession, parse } from '@vchernoy/calc';
import type { Element, ElementContent } from 'hast';
import type { LeafDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { flowFigure } from '../src/flow-figure.js';
import { readFlowGraph, type FlowGraph } from '../src/flow-graph.js';
import { flowLabelContent, readFlowLabel } from '../src/flow-labels.js';
import { flowLayout } from '../src/flow.js';
import { createProcessor } from '../src/index.js';

const program = parse([{ id: 'c', text: 'input n = 3 in 0..10\ninput off = 0 in 0..1' }]);
if (program.diagnostics.length) throw new Error('invalid fixture');

function setup(...lines: string[]) {
  const file = new VFile(lines.join('\n'));
  const reports: string[] = [];
  const ctx = {
    file, session: createSession(program), limits: { labelExpressions: 0 }, showsMissing: { missing: true } as const,
    at: (node: { position?: { start: { line: number; column: number } } | undefined }) => node.position?.start,
    report: (d: { message: string }, place: { line: number } | undefined) => { reports.push(`${place!.line}: ${d.message}`); },
  };
  return { ctx, nodes: createProcessor().parse(file).children, reports };
}

describe('the label of a node or an edge', () => {
  const read = (label: string, shown = true, used = 0) => {
    const { ctx, nodes } = setup(`::node[${label}]`);
    ctx.limits.labelExpressions = used;
    return { label: readFlowLabel(nodes[0] as LeafDirective, shown, ctx), used: ctx.limits.labelExpressions };
  };

  it('is text with live values', () => {
    expect(read('').label).toEqual([]);
    expect(read(' a *b* \\{{n}} ').label).toEqual(['a *b* {{n}}']);
    expect(read('a {{n + 1 | fixed:2}} b {{1 / off}}')).toEqual({ used: 2, label: [
      'a ', { expression: 'n + 1', spec: 'fixed:2', format: { kind: 'fixed', digits: 2 }, result: { kind: 'value', value: 4 } },
      ' b ', { expression: '1 / off', spec: undefined, format: { kind: 'auto' }, result: expect.objectContaining({ kind: 'error', message: 'division by zero' }) },
    ] });
  });

  it('takes the format after the block, not after a | in a text of the block (#866)', () => {
    const block = '{ s = "a|b"; if s == "a|b" then n else 0 }';
    expect(read(`{{ ${block} | fixed:2 }}`).label).toMatchObject([{ expression: block, spec: 'fixed:2', format: { kind: 'fixed', digits: 2 }, result: { value: 3 } }]);
    expect(read(`{{ ${block} }}`).label).toMatchObject([{ expression: block, spec: undefined, format: { kind: 'auto' }, result: { value: 3 } }]);
  });

  it('is not evaluated in a hidden flow, but is counted and checked', () => {
    expect(read('{{1 / off}}', false)).toMatchObject({ used: 1, label: [{ result: { kind: 'value', value: 0 } }] });
    expect(read('{{nope}}', false).label).toBe('in {{nope}}: unknown name "nope"');
  });

  it.each([
    ['x'.repeat(81), 'a label can be at most 80 characters', 0],
    ['{{n}} {{n', 'unclosed {{ in a label', 0],
    ['{{x_{1}}}', 'malformed {{…}} in a label: inner braces must form a Calc block, as in {{ { y = 2; y } }}', 0],
    ['{{ }}', 'malformed {{…}} in a label', 1],
    ['{{n | nope}}', expect.stringMatching(/^in \{\{n \| nope\}\}: /), 1],
    ['{{n}}{{n}}{{n}}{{n}}{{n}}', 'a label can have at most 4 {{…}} placeholders', 4],
    ['{{{ y = 2; y }}}', expect.stringContaining('put a space after {{'), 1],
  ])('%s is a problem', (label, message, used) => {
    expect(read(label)).toEqual({ label: message, used });
  });

  it('counts toward the limit of the document', () => {
    expect(read('{{n}}', true, 255)).toMatchObject({ label: [{ expression: 'n' }], used: 256 });
    expect(read('{{n}}', true, 256)).toEqual({ label: 'document exceeds 256 label expressions', used: 257 });
  });

  it('becomes text and the spans that the runtime updates', () => {
    const { label } = read('a {{n | int}} {{1 / off}}');
    if (typeof label === 'string') throw new Error(label);
    const content = flowLabelContent(label, true, result => (result.kind === 'value' ? `<${result.value}>` : 'bad'));
    expect(content).toEqual([
      { type: 'text', value: 'a ' },
      { type: 'element', tagName: 'span', properties: { className: ['active-value'], dataActiveValue: 'n', dataActiveFormat: 'int' }, children: [{ type: 'text', value: '<3>' }] },
      { type: 'text', value: ' ' },
      { type: 'element', tagName: 'span', properties: { className: ['active-value', 'active-error'], dataActiveValue: '1 / off' }, children: [{ type: 'text', value: 'bad' }] },
    ]);
    expect(flowLabelContent(label.slice(1, 2), false, () => 'unused')).toMatchObject([{ children: [{ value: '' }] }]);
  });
});

/** Reads a flow, as its line of the first problem and the message, or as the graph. */
function read(lines: string[], shown = true) {
  const { ctx, nodes, reports } = setup(...lines);
  const graph = readFlowGraph(nodes, shown, ctx);
  return { graph, reports, problem: 'problem' in graph ? [graph.where?.position?.start.line, graph.problem] : undefined };
}
const A = '::node[A]{id=a}', B = '::node[B]{id=b}';

describe('the nodes and edges of a flow', () => {
  it('are read into indexes; an edge may come before its nodes', () => {
    const { graph, reports } = read(['::edge[yes]{from=b to=a active=n}', A, '::node[B]{id=" b " shape=round active=off}', '::edge[]{from=a to=a}']);
    expect(graph).toMatchObject({
      nodes: [{ shape: 'box', label: ['A'], active: undefined }, { shape: 'round', label: ['B'], active: { expression: 'off', on: false } }],
      edges: [{ from: 1, to: 0, label: ['yes'], active: { expression: 'n', on: true } }, { from: 0, to: 0, label: [], active: undefined }],
    });
    expect(reports).toEqual([]);
  });

  it.each<[string[], number | undefined, string]>([
    [[], undefined, 'flow needs at least one ::node[Label]{id=…}'],
    [['::edge[]{from=a to=b}'], undefined, 'flow needs at least one ::node[Label]{id=…}'],
    [[A, 'text'], 2, 'flow children must be ::node[Label]{id=…} or ::edge[Label]{from=… to=…}'],
    [['::node[]{x=1}'], 1, 'a node accepts only id, shape and active'],
    [['::node[]{id=A shape=star}'], 1, 'a node needs id= of a lowercase letter, then up to 31 lowercase letters, digits, _ or -'],
    [[A, '::node[]{id=a shape=star}'], 2, 'duplicate node id "a"'],
    [['::node[]{id=a shape=star active}'], 1, 'unknown shape "star" (use box, round or diamond)'],
    [['::node[{{nope}}]{id=a active}'], 1, 'node "a": in {{nope}}: unknown name "nope"'],
    [['::node[]{id=a active}'], 1, 'node "a" needs a nonempty bracket label'],
    [['::node[A]{id=a active}'], 1, 'node "a": active= needs a calc expression'],
    [['::node[A]{id=a active=nope}'], 1, 'node "a": active: unknown name "nope"'],
    [[A, '::edge[{{]{x=1}'], 2, 'an edge accepts only from, to and active'],
    [[A, '::edge[{{]{from=a}'], 2, 'an edge needs from= and to= naming node ids'],
    [[A, '::edge[{{]{from=a to=c active}'], 2, 'edge a → c: unclosed {{ in a label'],
    [[A, '::edge[]{from=a to=c active}'], 2, 'edge a → c: active= needs a calc expression'],
    // An unknown id is found last, when all nodes are known.
    [[A, '::edge[]{from=x to=y}', '::edge[]{from=a to=b}', 'text'], 4, 'flow children must be ::node[Label]{id=…} or ::edge[Label]{from=… to=…}'],
    [[A, '::edge[]{from=a to=b}', '::edge[]{from=x to=y}', B], 3, 'edge x → y: unknown node id "x"'],
    [Array.from({ length: 41 }, (_, i) => `::node[N]{id=n${i}}`), 41, 'a flow can have at most 40 nodes'],
    [[A, ...Array.from({ length: 81 }, () => '::edge[]{from=a to=a}')], 82, 'a flow can have at most 80 edges'],
  ])('%j has a problem', (lines, line, message) => {
    expect(read(lines).problem).toEqual([line, message]);
  });

  it('report an active= that fails at its line, even if a later line has a problem', () => {
    const lines = ['::node[A]{id=a active="1 / off"}', '::edge[]{from=a to=a active="2 / off"}', 'text'];
    expect(read(lines).reports).toEqual(['1: node "a" active: division by zero', '2: edge a → a active: division by zero']);
    expect(read(lines.slice(0, 2)).graph).toMatchObject({ nodes: [{ active: { on: false } }], edges: [{ active: { on: false } }] });
    expect(read(lines, false).reports).toEqual([]);
  });
});

describe('the figure of a flow', () => {
  const figure = (lines: string[], direction: 'down' | 'right' = 'down') => {
    const graph = read(lines).graph as FlowGraph;
    const layout = flowLayout(graph.nodes.length, graph.edges);
    if (layout.kind === 'error') throw new Error(layout.message);
    return flowFigure({ title: 'T', direction, graph, layout, content: label => flowLabelContent(label, true, () => '') });
  };
  const textOf = (node: ElementContent): string => (node.type === 'text' ? node.value : node.type === 'element' ? node.children.map(textOf).join('') : '');
  const classesOf = (node: ElementContent) => ((node as Element).properties.className as string[]).join(' ');
  const LINES = ['::node[A]{id=a active=n}', B, '::edge[go]{from=a to=b active=n}', '::edge[back]{from=b to=a active=off}', '::edge[]{from=a to=a}'];

  it('has the size, the edges as numbers, and the direction only if it is right', () => {
    expect(figure(LINES).hProperties).toEqual({ className: ['active-chart', 'active-flow'], dataActiveChart: 'flow', dataActiveFlowSize: '2 1', dataActiveFlowEdges: '0 0 1 0 0 1,1 0 0 0 0 0,0 0 0 0 0 0' });
    expect(figure(LINES, 'right').hProperties).toMatchObject({ className: ['active-chart', 'active-flow', 'active-flow-right'], dataActiveFlowDirection: 'right' });
  });

  it('draws the nodes, then the labels of the edges that have one', () => {
    const scroll = figure(LINES).hChildren[1] as Element;
    const grid = scroll.children[0] as Element;
    expect(grid.properties).toMatchObject({ role: 'img', ariaLabel: 'Flowchart: T' });
    expect(grid.children.map(node => [textOf(node), classesOf(node), (node as Element).properties.dataActiveFlowEdge])).toEqual([
      ['A', 'active-flow-node active-flow-r1 active-flow-c1 active-flow-box active-flow-on', undefined],
      ['B', 'active-flow-node active-flow-r2 active-flow-c1 active-flow-box', undefined],
      ['go', 'active-flow-label active-flow-g1 active-flow-c1 active-flow-p4 active-flow-on', '0'],
      ['back', 'active-flow-label active-flow-r2 active-flow-s1 active-flow-back-label', '1'],
    ]);
  });

  it('puts the label of an edge from a node to itself beside the node, as that of an edge back', () => {
    const [, scroll, steps] = figure([A, '::node[B]{id=b}', '::edge[go]{from=a to=b}', '::edge[again]{from=b to=b active=n}']).hChildren as Element[];
    expect((scroll!.children[0] as Element).children.slice(2).map(node => [textOf(node), classesOf(node)])).toEqual([
      ['go', 'active-flow-label active-flow-g1 active-flow-c1 active-flow-p4'],
      ['again', 'active-flow-label active-flow-r2 active-flow-s1 active-flow-back-label active-flow-on'],
    ]);
    expect(steps!.children.map(textOf)).toEqual(['A → go: B', 'B → again: B (current)']);
  });

  it('lists every node with its outgoing edges as the text alternative', () => {
    const steps = figure(LINES).hChildren[2] as Element;
    expect(steps.properties).toMatchObject({ role: 'list', ariaLabel: 'Flowchart steps: T' });
    expect(steps.children.map(textOf)).toEqual(['A (current) → go: B (current); A', 'B → back: A (current)']);
  });
});
