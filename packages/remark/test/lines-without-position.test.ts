import type { Element, Root as HastRoot } from 'hast';
import type { Node, Parent, Root } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import { describe, expect, it } from 'vitest';
import { VFile } from 'vfile';
import { createProcessor } from '../src/index.js';

const CALC = '```calc\ninput n = 3 in 0..10\ninput s = 1 in [1, 2]\nitems = [1, 2]\n```\n\n';
/** The line after them. */
const CHART = 7;
const ZERO = '1 / (n - 3)';

/** Renders a document after `change`, which stands for a plugin that runs before active-md. */
function render(markdown: string, change: (tree: Root) => void) {
  const file = new VFile(CALC + markdown);
  const processor = createProcessor({ locale: 'en-US' });
  const tree = processor.parse(file);
  change(tree);
  const html = processor.runSync(tree, file) as HastRoot;
  return { html, messages: file.messages.map(m => [m.line, m.reason]) };
}

/** Takes the positions of a node and its content away: a node that a plugin makes has none. */
function unplace(node: Node): void {
  delete node.position;
  if ('children' in node) (node as Parent).children.forEach(unplace);
}
/** All the text of a tree, with its elements run together. */
const textOf = (node: HastRoot | Element): string => node.children.map(child => (child.type === 'text' ? child.value : 'children' in child ? textOf(child as Element) : '')).join('');
const chartOf = (tree: Root, index = 1) => tree.children[index] as ContainerDirective;

describe('a problem in a line without a position, as a plugin makes it, is at the chart (#877)', () => {
  it.each<[problem: string, chart: string, line: number, message: string]>([
    ['a value of a bar', `:::bars[T]\n::bar[A]{value=n}\n::bar[B]{value="${ZERO}"}\n:::`, 2, 'bar "B": division by zero'],
    ['show= of a bar', `:::bars[T]\n::bar[A]{value=n}\n::bar[B]{value=n show="${ZERO}"}\n:::`, 2, 'bar "B": show: division by zero'],
    ['{{…}} in the label of a bar', `:::bars[T]\n::bar[A]{value=n}\n::bar[B {{${ZERO}}}]{value=n}\n:::`, 2, `chart label: ${ZERO}: division by zero`],
    [':value in the label of a bar', `:::bars[T]\n::bar[A]{value=n}\n::bar[B :value[${ZERO}]]{value=n}\n:::`, 2, `chart label: ${ZERO}: division by zero`],
    ['an option of a bar', ':::bars[T]\n::bar[A]{value=n}\n::bar[B]{value=nope}\n:::', 2, 'bar "B": unknown name "nope"'],
    ['a value of a segment', `:::bars[T]\n::bar[A]\n::segment[S]{value="${ZERO}"}\n:::`, 2, 'bar "A", segment "S": division by zero'],
    ['show= of a segment', `:::bars[T]\n::bar[A]\n::segment[S]{value=n show="${ZERO}"}\n:::`, 2, 'bar "A", segment "S": show: division by zero'],
    ['a value of generated bars', `:::bars[T]{rows=items limit=2}\n::bar[B]{value="row / (n - 3)"}\n:::`, 1, 'bars "T", bar (row 1): division by zero'],
    ['a value of a slice', ':::pie[T]\n::slice[A]{value=n}\n::slice[B]{value=-n}\n:::', 2, 'slice "B": a slice value can\'t be negative (got -3)'],
    ['show= of a slice', `:::pie[T]\n::slice[A]{value=n}\n::slice[B]{value=n show="${ZERO}"}\n:::`, 2, 'slice "B": show: division by zero'],
    ['a value of a series', `:::line[T]{rows=items limit=2}\n::series[S]{value="row / (n - 3)"}\n:::`, 1, 'line "T", series "S" (row 1): division by zero'],
    ['show= of a series', `:::line[T]{rows=items limit=2}\n::series[S]{value=row show="${ZERO}"}\n:::`, 1, 'line "T", series "S": show: division by zero'],
    ['active= of a flow node', `:::flow[T]\n::node[A]{id=a}\n::node[B]{id=b active="${ZERO}"}\n:::`, 2, 'node "b" active: division by zero'],
    ['active= of a flow edge', `:::flow[T]\n::node[A]{id=a}\n::node[B]{id=b}\n::edge[E]{from=a to=b active="${ZERO}"}\n:::`, 3, 'edge a → b active: division by zero'],
    ['an option of a flow edge', ':::flow[T]\n::node[A]{id=a}\n::edge[E]{from=a to=b}\n:::', 2, 'edge a → b: unknown node id "b"'],
    ['a value of a point', `:::numberline[T]{min=0 max=1}\n::point[A]{value=n}\n::point[B]{value="${ZERO}"}\n:::`, 2, 'point "B": division by zero'],
    ['a value of a range', `:::numberline[T]{min=0 max=1}\n::point[A]{value=n}\n::range[B]{from=0 to="${ZERO}"}\n:::`, 2, 'range "B": division by zero'],
    ['a value of a table column', `:::table[T]{rows=items limit=2}\n::col[A]{value=row}\n::col[B]{value="row / (n - 3)"}\n:::`, 2, 'table "T", column "B" (row 1): division by zero'],
    ['the label of an option', ':::select[T]{input=s}\n::option[A]{value=1}\n::option[B {{nope}}]{value=2}\n:::', 2, 'control label: unknown name "nope"'],
    ['the title', `:::bars[T {{${ZERO}}}]\n::bar[A]{value=n}\n:::`, 0, `chart label: ${ZERO}: division by zero`],
  ])('%s', (_problem, chart, line, message) => {
    expect(render(chart, () => {}).messages).toEqual([[CHART + line, message]]);
    expect(render(chart, tree => chartOf(tree).children.forEach(unplace)).messages).toEqual([[CHART, message]]);
    // Without a position for the chart there is no place to name, and not that of an earlier directive either.
    expect(render(`::slider[N]{input=n}\n\n${chart}`, tree => unplace(chartOf(tree, 2))).messages).toEqual([[undefined, message]]);
  });

  it('and a live value in its label is where the author put it, once', () => {
    const label = (change: (tree: Root) => void) => {
      const { html, messages } = render(':::bars[T]\n::bar[A :value[n * 2] of {{n}} b]{value=1}\n:::', change);
      return [messages, textOf(html)];
    };
    const written = label(() => {});
    expect(written).toEqual([[], expect.stringContaining('A 6 of 3 b')]);
    expect(label(tree => chartOf(tree).children.forEach(unplace))).toEqual(written);
  });

  it('at each chart, if a plugin puts the same node into two', () => {
    const chart = ':::pie[T]\n::slice[A]{value=n}\n:::';
    const line = { type: 'leafDirective' as const, name: 'slice', attributes: { value: ZERO }, children: [{ type: 'text' as const, value: 'B' }] };
    const { html, messages } = render(`${chart}\n\n${chart}`, tree => [1, 2].forEach(i => chartOf(tree, i).children.push(line)));
    expect(messages).toEqual([[CHART, 'slice "B": division by zero'], [CHART + 4, 'slice "B": division by zero']]);
    // The position is only for the message. The line isn't in the document, so neither tree may say that it is.
    expect(line).not.toHaveProperty('position');
    const figures = (html.children[0] as Element).children.filter((node): node is Element => node.type === 'element' && node.tagName === 'figure');
    expect(figures.map(figure => figure.position?.start.line)).toEqual([CHART, CHART + 4]);
    expect(JSON.stringify(figures.map(figure => figure.children))).not.toContain('"position"');
  });

  it('and a check after the last directive does not point at it', () => {
    const radio = ':::radio[R]{input=n}\n::option[Three]{value=3}\n::option[Nine]{value=9}\n:::';
    const message = 'radio options must fit the range of numeric controls sharing its input';
    expect(render(`${radio}\n\n::edit[N]{input=n max=5}`, () => {}).messages).toEqual([[CHART, message]]);
    expect(render(`${radio}\n\n::edit[N]{input=n max=5}`, tree => unplace(chartOf(tree))).messages).toEqual([[undefined, message]]);
  });
});
