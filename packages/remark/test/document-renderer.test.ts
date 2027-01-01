import { createSession, parse } from '@vchernoy/calc';
import type { Root } from 'mdast';
import { expect, it } from 'vitest';
import { VFile } from 'vfile';
import { createConditions } from '../src/conditions.js';
import type { Directive } from '../src/directive-context.js';
import { indexDocument } from '../src/document-index.js';
import { createDocumentRenderer } from '../src/document-renderer.js';
import { createReporter } from '../src/document-report.js';
import { createProcessor } from '../src/index.js';
import { listInputs } from '../src/program-inputs.js';

const CALC = 'input n = 1 in 0..10\ninput m = 1 in 0..1\nitems = for i in range(1, 200) do { i: i }';

/** A document after the walk, without the phases around it. */
function render(source: string, { seeds = [], quiz = [] }: { seeds?: string[]; quiz?: string[] } = {}) {
  const file = new VFile(source);
  const tree: Root = createProcessor().parse(source);
  const program = parse([{ id: 'c', text: CALC }]);
  const index = indexDocument(tree);
  const conditions = createConditions(index);
  const renderer = createDocumentRenderer({
    file, options: { locale: 'en-US' }, program, session: createSession(program), inputs: listInputs(program), seeds: new Set(seeds),
    quizNodes: { has: node => quiz.includes(node.name) }, conditions, report: createReporter(file),
  });
  renderer.render(tree);
  const messages = () => file.messages.map(m => `${m.line}: ${m.reason}`);
  return { tree, index, renderer, messages };
}
const html = (node: unknown) => JSON.stringify((node as Directive).data);

it('renders directives and formulas in place, and leaves quiz directives to a later phase', () => {
  const { tree, messages } = render('::slider[N]{input=n}\n\n$$\n{{n + 1}}\n$$\n\n::quiz-submit[Check]', { quiz: ['quiz-submit'] });
  expect(messages()).toEqual([]);
  expect(html(tree.children[0])).toContain('"dataActiveInput":"n"');
  expect(html(tree.children[1])).toContain('"value":"{2}"');
  expect(tree.children[2]).toMatchObject({ type: 'leafDirective', name: 'quiz-submit' });
  expect(tree.children[2]!.data).toBeUndefined();
});

it('counts written and generated bars together', () => {
  const generated = `:::bars[G]{rows=items limit=200}\n::bar[B {{row.i}}]\n${Array.from({ length: 7 }, (_, i) => `::segment[S${i}]{value=row.i}`).join('\n')}\n:::`;
  const written = (bars: number) => `:::bars[W]\n${Array.from({ length: bars }, (_, i) => `::bar[A${i}]{value=1}`).join('\n')}\n:::`;
  // 1,400 generated segments leave room for 600 bars: 25 charts of 24.
  const full = Array.from({ length: 25 }, () => written(24)).join('\n\n');
  expect(render(`${generated}\n\n${full}`).messages()).toEqual([]);
  expect(render(`${generated}\n\n${full}\n\n${written(1)}`).messages()).toEqual([expect.stringContaining('document exceeds 2000 bars and segments in total')]);
  expect(render(`${written(1)}\n\n${full}\n\n${generated}`).messages()).toEqual([expect.stringContaining('this generated chart can show 1400')]);
});

it('checks options against a range that a later control narrows', () => {
  const { tree, index, renderer, messages } = render(':::radio[R]{input=n}\n::option[One]{value=1}\n::option[Nine]{value=9}\n:::\n\n::edit[N]{input=n max=5}\n\n:::radio[M]{input=m}\n::option[Off]{value=0}\n::option[On]{value=1}\n:::');
  expect(messages()).toEqual([]);
  renderer.checkOptionRanges(index.controls);
  expect(messages()).toEqual(['1: radio options must fit the range of numeric controls sharing its input']);
  expect(html(tree.children[0])).toContain('active-error');
  expect(html(tree.children[2])).toContain('"dataActiveInput":"m"');
});

it('knows which controls have a condition of their own', () => {
  const { index, renderer } = render(':edit[A]{input=n disabled="m > 0"} :edit[B]{input=n}');
  expect(index.controls.map(renderer.disabledCheck)).toEqual([{ expression: 'm > 0', disabledInput: 'n', deps: new Set(['m']) }, undefined]);
});

it('lets no action write a quiz seed', () => {
  const button = '::button[Go]{apply="{ n: 2 }"}';
  expect(render(button).messages()).toEqual([]);
  expect(render(button, { seeds: ['n'] }).messages()).toEqual([expect.stringMatching(/^1: apply: .*n/)]);
});
