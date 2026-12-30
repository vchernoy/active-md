import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { flowGeometry, flowLayout, flowPorts, flowSvg, parseFlowEdges, parseFlowSize, type FlowEdgeCells } from '../src/flow.js';
import { renderActive } from '../src/index.js';

const doc = (html: string) => new JSDOM(html).window.document;
const calc = '```calc\ninput score = 640 in 300..850\ninput income = 4000 in 0..20000\napproved = score > 700 and income >= 3000\n```\n\n';
const LOAN = ':::flow[Loan decision]\n'
  + '::node[Apply]{id=apply shape=round}\n'
  + '::node[Credit score {{score}} > 700?]{id=check shape=diamond}\n'
  + '::node[Income {{income | fixed:0}} ≥ 3,000?]{id=income shape=diamond}\n'
  + '::node[Approved]{id=yes shape=round active=approved}\n'
  + '::node[Rejected]{id=no shape=round active="not approved"}\n'
  + '::edge[ ]{from=apply to=check}\n'
  + '::edge[yes]{from=check to=income active="score > 700"}\n'
  + '::edge[no]{from=check to=no active="score <= 700"}\n'
  + '::edge[yes]{from=income to=yes}\n'
  + '::edge[no]{from=income to=no}\n'
  + ':::\n';
const render = (md: string) => renderActive(md, { locale: 'en-US' });
/** The flow's source line by line, so errors can be checked against their child's line. */
const flow = (lines: string[], attrs = '') => `:::flow[T]${attrs}\n${lines.join('\n')}\n:::\n`;

describe('layout', () => {
  const cells = (count: number, edges: [number, number][]) => {
    const layout = flowLayout(count, edges.map(([from, to]) => ({ from, to })));
    if (layout.kind !== 'ok') throw new Error(layout.message);
    return layout;
  };

  it('puts each node on its longest path from a source', () => {
    // 0→1→2→3 and a skip 0→3: node 3 is on layer 3, not 1.
    const l = cells(4, [[0, 1], [1, 2], [2, 3], [0, 3]]);
    expect(l.cells.map(c => c.layer)).toEqual([0, 1, 2, 3]);
    expect(l.layers).toBe(4);
    expect(l.back).toEqual([false, false, false, false]);
  });

  it('finds back edges by DFS in source order and ignores them for layering', () => {
    const l = cells(3, [[0, 1], [1, 2], [2, 0], [1, 1]]);
    expect(l.back).toEqual([false, false, true, true]);
    expect(l.cells.map(c => c.layer)).toEqual([0, 1, 2]);
  });

  it('orders a layer by barycenters, ties keeping source order, and is deterministic', () => {
    // Sources a(0), b(1); children: x(2) of b, y(3) of a. The sweeps put y under a and x under b.
    const l = cells(4, [[1, 2], [0, 3]]);
    expect(l.cells).toEqual([{ layer: 0, slot: 0 }, { layer: 0, slot: 1 }, { layer: 1, slot: 1 }, { layer: 1, slot: 0 }]);
    expect(flowLayout(4, [{ from: 1, to: 2 }, { from: 0, to: 3 }])).toEqual(l);
    // Ties (no neighbors) keep source order; a narrower layer is centered.
    expect(cells(3, []).cells.map(c => c.slot)).toEqual([0, 1, 2]);
    expect(cells(4, [[0, 1], [0, 2], [0, 3]]).cells.map(c => [c.layer, c.slot])).toEqual([[0, 1], [1, 0], [1, 1], [1, 2]]);
  });

  it('reports too many layers or too many nodes in a layer at the first node over the limit', () => {
    const chain = Array.from({ length: 12 }, (_, i) => ({ from: i, to: i + 1 }));
    expect(flowLayout(13, chain)).toMatchObject({ kind: 'error', node: 12, message: expect.stringContaining('12 layers') });
    expect(flowLayout(12, chain.slice(0, 11)).kind).toBe('ok');
    // Nodes declared in reverse: the error is at the node on the 13th layer (index 1), not a deeper one.
    const reversed = Array.from({ length: 13 }, (_, i) => ({ from: 13 - i, to: 12 - i }));
    expect(flowLayout(14, reversed)).toMatchObject({ kind: 'error', node: 1 });
    expect(flowLayout(9, [])).toMatchObject({ kind: 'error', node: 8, message: expect.stringContaining('8 nodes') });
  });
});

describe('geometry', () => {
  const edge = (fromLayer: number, fromSlot: number, toLayer: number, toSlot: number, shape = 0, on = false): FlowEdgeCells => ({ fromLayer, fromSlot, toLayer, toSlot, shape, on });

  it('spreads ports along a side in the order the edges head off', () => {
    expect(flowPorts([edge(0, 0, 1, 1), edge(0, 0, 1, 0)], 2)).toEqual({ out: [6, 2], in: [4, 4] });
    // A back edge has no port.
    expect(flowPorts([edge(1, 0, 0, 0)], 1)).toEqual({ out: [0], in: [0] });
  });

  it('draws straight, bent, skipping and back edges in em with arrowheads', () => {
    const g = flowGeometry({ layers: 3, width: 2 }, [edge(0, 0, 1, 0), edge(1, 0, 2, 1, 2), edge(0, 0, 2, 0), edge(2, 0, 0, 0)], 'down');
    expect(g.width).toBe(26);
    expect(g.height).toBe(18);
    expect(g.edges.map(e => e.line)).toEqual([
      // Leaves at port 2 of 8 (the skipping edge takes port 6), bends in the gap, enters the target's middle.
      'M2.5 2L2.5 5.5L5 5.5L5 6.4',
      // Into a diamond's middle: the tip is its top vertex.
      'M5 9L5 12.5L18 12.5L18 13.4',
      // Skips a layer along the gap beside its source's slot; turns again just above the target.
      'M7.5 2L7.5 5.5L11.5 5.5L11.5 13.1L5 13.1L5 13.4',
      // Back: out of the end side, around the margin, into the target's end side.
      'M5 16L23.5 16L23.5 2L10.6 2',
    ]);
    expect(g.edges[0]!.head).toBe('M5 7L5.35 6.4L4.65 6.4Z');
    expect(g.edges[3]!.head).toBe('M10 2L10.6 2.35L10.6 1.65Z');
    expect(g.edges.map(e => e.back)).toEqual([false, false, false, true]);
    // direction=right swaps the axes and uses its own cell size.
    const r = flowGeometry({ layers: 2, width: 1 }, [edge(0, 0, 1, 0)], 'right');
    expect([r.width, r.height, r.edges[0]!.line]).toEqual([25, 7, 'M5 2L14.4 2']);
  });

  it('builds the SVG from numbers and fixed class names only', () => {
    expect(flowSvg({ layers: 2, width: 1 }, [edge(0, 0, 1, 0, 0, true)], 'down')).toBe(
      '<svg class="active-flow-svg" viewBox="0 0 13 11" width="13em" height="11em" aria-hidden="true" focusable="false">'
      + '<g class="active-flow-edge active-flow-on"><path class="active-flow-line" d="M5 2L5 6.4"></path><path class="active-flow-head" d="M5 7L5.35 6.4L4.65 6.4Z"></path></g></svg>');
  });

  it('parses the data attributes strictly', () => {
    expect(parseFlowSize('4 2')).toEqual({ layers: 4, width: 2 });
    for (const bad of ['13 1', '1 9', '0 1', '1', '1 1 1', ' 1 1', 3]) expect(parseFlowSize(bad)).toBeUndefined();
    const size = { layers: 2, width: 2 };
    expect(parseFlowEdges('0 0 1 1 2 1', size)).toEqual([edge(0, 0, 1, 1, 2, true)]);
    expect(parseFlowEdges('', size)).toEqual([]);
    for (const bad of ['0 0 2 0 0 0', '0 0 1 2 0 0', '0 0 1 0 3 0', '0 0 1 0 0 2', '0 0 1 0 0', '0 0 1 0 0 0,', '<b>', undefined]) {
      expect(parseFlowEdges(bad, size)).toBeUndefined();
    }
    expect(parseFlowEdges(Array(81).fill('0 0 1 0 0 0').join(','), size)).toBeUndefined();
  });
});

describe('rendering', () => {
  it('renders nodes on grid classes, edge labels, the SVG and a text alternative', () => {
    const result = render(calc + LOAN);
    expect(result.messages).toEqual([]);
    const fig = doc(result.html).querySelector('figure.active-flow')!;
    expect(fig.querySelector('figcaption')!.textContent).toBe('Loan decision');
    expect(fig.getAttribute('data-active-flow-size')).toBe('4 2');
    expect(fig.getAttribute('data-active-flow-edges')).toBe('0 0 1 0 2 0,1 0 2 0 2 0,1 0 3 1 1 1,2 0 3 0 1 0,2 0 3 1 1 0');
    const grid = fig.querySelector('.active-flow-grid')!;
    expect(grid.getAttribute('role')).toBe('img');
    expect(grid.getAttribute('aria-label')).toBe('Flowchart: Loan decision');
    expect([...grid.querySelectorAll('.active-flow-node')].map(n => n.className)).toEqual([
      'active-flow-node active-flow-r1 active-flow-c1 active-flow-round',
      'active-flow-node active-flow-r2 active-flow-c1 active-flow-diamond',
      'active-flow-node active-flow-r3 active-flow-c1 active-flow-diamond',
      'active-flow-node active-flow-r4 active-flow-c1 active-flow-round',
      'active-flow-node active-flow-r4 active-flow-c2 active-flow-round active-flow-on',
    ]);
    // {{…}} placeholders are the :value markup, rendered with the current values.
    const value = grid.querySelectorAll('.active-flow-node')[2]!.querySelector('[data-active-value]')!;
    expect([value.textContent, value.getAttribute('data-active-value'), value.getAttribute('data-active-format')]).toEqual(['4,000', 'income', 'fixed:0']);
    expect([...grid.querySelectorAll('.active-flow-label')].map(l => [l.textContent, l.className])).toEqual([
      ['yes', 'active-flow-label active-flow-g2 active-flow-c1 active-flow-p2'],
      ['no', 'active-flow-label active-flow-g2 active-flow-c1 active-flow-p6 active-flow-on'],
      ['yes', 'active-flow-label active-flow-g3 active-flow-c1 active-flow-p2'],
      ['no', 'active-flow-label active-flow-g3 active-flow-c1 active-flow-p6'],
    ]);
    const svg = grid.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect([...svg.querySelectorAll('g')].map(g => g.getAttribute('class'))).toEqual([
      'active-flow-edge', 'active-flow-edge', 'active-flow-edge active-flow-on', 'active-flow-edge', 'active-flow-edge',
    ]);
    const steps = fig.querySelector('ul.active-flow-steps')!;
    expect(steps.className).toBe('active-flow-steps active-visually-hidden');
    expect([...steps.querySelectorAll(':scope > li')].map(li => li.textContent)).toEqual([
      'Apply → Credit score 640 > 700?',
      'Credit score 640 > 700? → yes: Income 4,000 ≥ 3,000? (current); no: Rejected (current)',
      'Income 4,000 ≥ 3,000? → yes: Approved; no: Rejected',
      'Approved (current)',
      'Rejected (current)',
    ]);
    // "(current)" shows only for highlighted items (by CSS); here the "no" edge and Rejected.
    expect([...steps.querySelectorAll('.active-flow-on')].map(e => e.getAttribute('data-active-flow-on'))).toEqual(['score <= 700', 'not approved']);
  });

  it('never puts document text into the SVG', () => {
    const md = '```calc\ninput x = 1\n```\n\n:::flow[<b>T</b>]\n::node[<script>alert(1)</script> "quoted"]{id=a}\n::node[B {{x}}]{id=b active="x > 0"}\n::edge[<img src=x>]{from=a to=b}\n:::\n';
    const html = render(md).html;
    const svg = html.slice(html.indexOf('<svg'), html.indexOf('</svg>') + 6);
    expect(svg).toMatch(/^<svg class="active-flow-svg" viewBox="[\d. ]+" width="[\d.]+em" height="[\d.]+em" aria-hidden="true" focusable="false">(<g class="[a-z -]+"><path class="active-flow-line" d="[MLZ\d. -]+"><\/path><path class="active-flow-head" d="[MLZ\d. -]+"><\/path><\/g>)+<\/svg>$/);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(doc(html).querySelector('.active-flow-node')!.textContent).toBe('<script>alert(1)</script> "quoted"');
  });

  it('supports direction=right', () => {
    const html = render(flow(['::node[A]{id=a}', '::node[B]{id=b}', '::edge[back]{from=b to=a}', '::edge{from=a to=b}'], '{direction=right}')).html;
    const fig = doc(html).querySelector('figure')!;
    expect(fig.className).toBe('active-chart active-flow active-flow-right');
    expect(fig.getAttribute('data-active-flow-direction')).toBe('right');
    expect(fig.querySelector('.active-flow-label')!.className).toBe('active-flow-label active-flow-r2 active-flow-s1 active-flow-back-label');
    expect(fig.querySelector('.active-flow-back')).not.toBeNull();
  });

  it('does not evaluate a flow inside a hidden condition, but still lays it out', () => {
    const md = '```calc\ninput show = 0 in 0..1\n```\n\n::::when[show]\n' + flow(['::node[A {{1/0}}]{id=a active="1/0"}']) + '::::\n';
    const result = render(md);
    expect(result.messages).toEqual([]);
    const d = doc(result.html);
    expect(d.querySelector('.active-flow-node')!.className).not.toContain('active-flow-on');
    expect(d.querySelector('[data-active-value]')!.textContent).toBe('');
    expect(d.querySelector('svg.active-flow-svg')).not.toBeNull();
  });

  it('reports an evaluation error of active= at its child and leaves it unhighlighted', () => {
    const result = render('```calc\ninput x = 0\n```\n\n' + flow(['::node[A]{id=a}', '::node[B]{id=b active="1 / x"}']));
    expect(result.messages).toEqual([expect.objectContaining({ message: expect.stringContaining('node "b" active:'), line: 7, column: 1 })]);
    expect(doc(result.html).querySelectorAll('.active-flow-node')[1]!.className).not.toContain('active-flow-on');
  });
});

describe('errors', () => {
  // The flow starts on line 1; its first child is on line 2.
  const cases: [string, string[], string, number, string?][] = [
    ['an unknown flow attribute', ['::node[A]{id=a}'], 'flow accepts only direction', 1, '{size=2}'],
    ['an unknown direction', ['::node[A]{id=a}'], 'unknown direction "up"', 1, '{direction=up}'],
    ['a child that is not a node or edge', ['::node[A]{id=a}', 'text'], 'flow children must be', 3],
    ['a missing id', ['::node[A]'], 'a node needs id=', 2],
    ['a malformed id', ['::node[A]{id=Bad}'], 'a node needs id=', 2],
    ['a duplicate id', ['::node[A]{id=a}', '::node[B]{id=a}'], 'duplicate node id "a"', 3],
    ['an unknown shape', ['::node[A]{id=a shape=star}'], 'unknown shape "star"', 2],
    ['an unknown node attribute', ['::node[A]{id=a color=1}'], 'a node accepts only id, shape and active', 2],
    ['an empty node label', ['::node[ ]{id=a}'], 'node "a" needs a nonempty bracket label', 2],
    ['a long label', ['::node[' + 'x'.repeat(81) + ']{id=a}'], 'at most 80 characters', 2],
    ['too many placeholders', ['::node[{{1}}{{2}}{{3}}{{4}}{{5}}]{id=a}'], 'at most 4 {{…}} placeholders', 2],
    ['an unclosed placeholder', ['::node[A {{1]{id=a}'], 'unclosed {{', 2],
    ['a bad placeholder format', ['::node[A {{1 | nope}}]{id=a}'], 'in {{1 | nope}}', 2],
    ['an unknown name in a placeholder', ['::node[A {{nope}}]{id=a}'], 'in {{nope}}', 2],
    ['an empty active', ['::node[A]{id=a active=""}'], 'active= needs a calc expression', 2],
    ['an active that does not compile', ['::node[A]{id=a active="nope + 1"}'], 'node "a": active:', 2],
    ['an edge without to', ['::node[A]{id=a}', '::edge{from=a}'], 'an edge needs from= and to=', 3],
    ['an unknown edge attribute', ['::node[A]{id=a}', '::edge{from=a to=a dashed=1}'], 'an edge accepts only from, to and active', 3],
    ['an unknown edge target', ['::node[A]{id=a}', '::node[B]{id=b}', '::edge[x]{from=a to=c}'], 'unknown node id "c"', 4],
  ];
  it.each(cases)('reports %s at its position', (_, lines, message, line, attrs) => {
    const result = render('```calc\ninput x = 1\n```\n\n' + flow(lines, attrs));
    // The calc block takes 3 lines and a blank one.
    expect(result.messages).toEqual([expect.objectContaining({ message: expect.stringContaining(message), line: line + 4, column: 1, severity: 'error' })]);
    expect(result.html).not.toContain('active-flow-grid');
    expect(result.html).toContain('active-error');
  });

  it('needs a title and at least one node', () => {
    expect(render(':::flow\n::node[A]{id=a}\n:::\n').messages[0]).toMatchObject({ message: expect.stringContaining('nonempty bracket title'), line: 1 });
    expect(render(':::flow[T]\n:::\n').messages[0]).toMatchObject({ message: expect.stringContaining('at least one'), line: 1 });
  });

  it('enforces the node, edge, layer and width limits at the offending child', () => {
    const nodes = (n: number) => Array.from({ length: n }, (_, i) => `::node[N${i}]{id=n${i}}`);
    expect(render(flow(nodes(41))).messages[0]).toMatchObject({ message: expect.stringContaining('at most 40 nodes'), line: 42 });
    expect(render(flow([...nodes(2), ...Array(81).fill('::edge{from=n0 to=n1}')])).messages[0]).toMatchObject({ message: expect.stringContaining('at most 80 edges'), line: 84 });
    const chain = Array.from({ length: 12 }, (_, i) => `::edge{from=n${i} to=n${i + 1}}`);
    expect(render(flow([...nodes(13), ...chain])).messages[0]).toMatchObject({ message: expect.stringContaining('12 layers'), line: 14 });
    expect(render(flow(nodes(9))).messages[0]).toMatchObject({ message: expect.stringContaining('8 nodes'), line: 10 });
    expect(render(flow([...nodes(12), ...chain.slice(0, 11), '::edge{from=n11 to=n0}'])).messages).toEqual([]);
  });

  it('keeps \\{{ literal in labels and counts placeholders in the document budget', () => {
    const r = render(calc + flow(['::node[Use \\{{x}} and {{score}}]{id=a}']));
    expect(r.messages).toEqual([]);
    expect(doc(r.html).querySelector('.active-flow-node')!.textContent).toBe('Use {{x}} and 640');
    const many = Array.from({ length: 65 }, (_, i) => `::node[{{score}} {{score}} {{score}} {{score}}]{id=n${i}}`);
    const flows = [many.slice(0, 40), many.slice(40)].map(lines => flow(lines)).join('\n');
    expect(render(calc + flows).messages).toContainEqual(expect.objectContaining({ message: 'node "n64": document exceeds 256 label expressions' }));
  });

  it('shares the label-expression budget with controls before and after flows', () => {
    const lines = Array.from({ length: 8 }, (_, i) => `::node[{{score}} {{score}} {{score}} {{score}}]{id=n${i}}`);
    const flows = Array.from({ length: 8 }, () => flow(lines)).join('\n');
    const control = ':slider[{{1}}]{input=score}\n\n';
    expect(render(calc + flows).messages).toEqual([]);
    expect(render(calc + control + flows).messages).toContainEqual(expect.objectContaining({
      message: 'node "n7": document exceeds 256 label expressions',
    }));
    expect(render(calc + flows + control).messages).toContainEqual(expect.objectContaining({
      message: 'control label: document exceeds 256 label expressions',
    }));
  });

});
