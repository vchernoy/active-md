import type { Paragraph, Parent, Root, RootContent } from 'mdast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import { CALLOUTS } from './container-directives.js';
import { controlName, isSelection } from './control-nodes.js';
import { SHOWS_MISSING, type Directive, type ReportFn } from './directive-context.js';
import type { DocumentIndex } from './document-index.js';
import { at } from './document-report.js';
import { GENERATOR_KEYS } from './generated-rows.js';
import { numericBinding } from './numeric-binding.js';
import { scanPlaceholders } from './placeholder-scan.js';
import { labelSource, walk } from './plugin-helpers.js';
import type { ProgramInputs } from './program-inputs.js';
import type { QuizInputProblem } from './quiz-inputs.js';
import { checkChartLabel, checkFlowLabel, type QuestionCheckContext } from './quiz-question-labels.js';
import { checkGeneratedRows, mayGenerateRows } from './quiz-question-rows.js';
import { SHAPE_ARGS, type ShapeKind } from './shape-sizes.js';

export type QuestionContentContext = Omit<QuestionCheckContext, 'checkReads'> & {
  index: Pick<DocumentIndex, 'inQuestion'>;
  inputs: Pick<ProgramInputs, 'arrays' | 'texts'>;
  inputProblem: QuizInputProblem;
  report: ReportFn;
};
type NodeCheckContext = QuestionCheckContext & Pick<QuestionContentContext, 'inputs'>;

/** Whether the children of a node are content of their own. 'skip': they are shown as text, or are already checked. */
type Visit = 'descend' | 'skip';

/** Containers that render their children. The source of any other one is shown as text. */
const CONTAINERS = new Set(['question', 'when', 'pie', 'bars', 'table', 'line', 'flow', 'numberline', 'checkbox', 'checkboxes', 'controls', 'radio', 'select', 'details', ...Object.keys(CALLOUTS)]);
/** Containers with a title that is a constant label, so :value and math in it do nothing. */
const CONSTANT_TITLES = new Set(['table', 'numberline', 'flow', 'radio', 'select', 'checkboxes', 'controls']);

/**
 * Reports what a question shows but a quiz can't copy into its snapshot (#86, #578): values that read an array, a record
 * or a string. It reads the original tree, so it also covers hidden branches, and it follows what each directive renders.
 */
export function checkQuestionContent(tree: Root, { file, session, limits, index, inputs, inputProblem, report }: QuestionContentContext): void {
  const ctx: NodeCheckContext = {
    file, session, limits, inputs,
    checkReads(where, names) {
      const problem = inputProblem(names);
      if (problem) report({ message: `quiz question: ${problem}`, severity: 'error' }, at(where));
      return !problem;
    },
  };
  walk(tree, (node, parent, i) => (index.inQuestion(node) && checkNode(node, parent, ctx) === 'skip' ? i + 1 : undefined));
}

function checkNode(node: RootContent, parent: Parent, ctx: NodeCheckContext): Visit {
  const family = parent.type === 'containerDirective' ? parent as ContainerDirective : undefined;
  switch (node.type) {
    case 'containerDirective': return checkContainer(node, ctx);
    case 'leafDirective': return checkLeaf(node, family, ctx);
    case 'textDirective': return checkText(node, ctx);
    case 'paragraph': return family && node.data?.directiveLabel ? checkTitle(node, family, ctx) : 'descend';
    case 'math': case 'inlineMath':
      for (const match of scanPlaceholders(node.value).matches) {
        ctx.checkReads(node, ctx.session.compile(numericBinding(match.source.trim()).expression, 'quiz-display', undefined, SHOWS_MISSING).deps);
      }
      return 'descend';
    default: return 'descend';
  }
}

function checkContainer(node: ContainerDirective, ctx: NodeCheckContext): Visit {
  if (!CONTAINERS.has(node.name)) return 'skip';
  if (isSelection(node)) {
    // The control reads its selection; its labels use constant rendering.
    const name = controlName(node, ctx.file);
    if (ctx.inputs.arrays.has(name)) ctx.checkReads(node, new Set([name]));
    return 'skip';
  }
  if (node.name === 'select' || node.name === 'radio') checkTextInput(node, ctx);
  if (node.name === 'when') {
    const label = node.children[0];
    const expression = label?.type === 'paragraph' && label.data?.directiveLabel ? labelSource(label, ctx.file).trim() : '';
    if (expression) ctx.checkReads(node, ctx.session.compile(expression, 'quiz-display').deps);
  }
  if (mayGenerateRows(node)) checkGeneratedRows(node, ctx);
  return 'descend';
}

function checkTitle(title: Paragraph, family: ContainerDirective, ctx: NodeCheckContext): Visit {
  if (CONSTANT_TITLES.has(family.name)) return 'skip';
  if (!['pie', 'line', 'bars'].includes(family.name)) return 'descend';
  checkChartLabel(title, family, ctx);
  return 'skip';
}

function checkText(node: TextDirective, ctx: NodeCheckContext): Visit {
  switch (node.name) {
    case 'value':
      ctx.checkReads(node, ctx.session.compileDisplay(labelSource(node, ctx.file).trim(), 'quiz-display', undefined, SHOWS_MISSING).deps);
      checkExpressions(node, ['good', 'bad'], ctx);
      return 'descend';
    case 'edit': checkTextInput(node, ctx); return 'skip';
    case 'meter': checkExpressions(node, ['value'], ctx); return 'skip';
    case 'input': case 'mark': case 'answer': return 'descend';
    // A :slider has a constant label, and the source of an unknown directive is shown as text.
    default: return 'skip';
  }
}

function checkLeaf(node: LeafDirective, family: ContainerDirective | undefined, ctx: NodeCheckContext): Visit {
  const { name } = node;
  if (name === 'choice' || name === 'quiz-submit') return 'descend';
  if (name === 'edit') checkTextInput(node, ctx);
  else if (name === 'meter') checkExpressions(node, ['value'], ctx);
  else if (name === 'grid') checkExpressions(node, ['filled'], ctx);
  else if (Object.hasOwn(SHAPE_ARGS, name)) checkExpressions(node, SHAPE_ARGS[name as ShapeKind], ctx);
  else if ((family?.name === 'pie' && name === 'slice') || (family?.name === 'bars' && (name === 'bar' || name === 'segment'))) return checkChartItem(node, family, ctx);
  else if (family?.name === 'line' && name === 'series') {
    checkExpressions(node, ['show'], ctx);
    checkChartLabel(node, node, ctx);
  } else if (family?.name === 'numberline' && name === 'point') checkExpressions(node, ['value'], ctx);
  else if (family?.name === 'numberline' && name === 'range') checkExpressions(node, ['from', 'to'], ctx);
  else if (family?.name === 'flow' && (name === 'node' || name === 'edge')) {
    checkExpressions(node, ['active'], ctx);
    checkFlowLabel(node, ctx);
  }
  // Every other leaf has a constant label (a column, an option) or is shown as its source.
  return 'skip';
}

/** A slice, bar or segment that the author wrote. The ones of generated rows are checked with the rows. */
function checkChartItem(node: LeafDirective, family: ContainerDirective, ctx: NodeCheckContext): Visit {
  const generated = Object.keys(family.attributes ?? {}).some(key => GENERATOR_KEYS.includes(key));
  if (generated && family.name === 'bars') return 'skip';
  checkExpressions(node, ['value', 'show'], ctx, SHOWS_MISSING);
  // A pie has no generated rows, so it is an error there; its labels are then read as ordinary content.
  if (generated) return 'descend';
  checkChartLabel(node, node, ctx);
  return 'skip';
}

function checkExpressions(node: Directive, keys: readonly string[], { session, checkReads }: NodeCheckContext, missing?: typeof SHOWS_MISSING): void {
  for (const key of keys) {
    const expression = node.attributes?.[key];
    if (typeof expression !== 'string' || !expression.trim()) continue;
    const compiled = missing ? session.compile(expression.trim(), 'quiz-display', undefined, missing) : session.compile(expression.trim(), 'quiz-display');
    checkReads(node, compiled.deps);
  }
}

/** A control shows the value of its input. Only some controls can hold a string. */
function checkTextInput(node: Directive, { file, inputs, checkReads }: NodeCheckContext): void {
  const name = controlName(node, file);
  if (inputs.texts.has(name)) checkReads(node, new Set([name]));
}
