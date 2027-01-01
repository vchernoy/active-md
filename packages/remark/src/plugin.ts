import { createSession, pageStepsUsed, withinPage, type Limits, type Program } from '@vchernoy/calc';
import type { Root } from 'mdast';
import type { TextDirective } from 'mdast-util-directive';
import type { Processor } from 'unified';
import type { VFile } from 'vfile';
import { takeCalcBlocks, type CalcBlock } from './calc-blocks.js';
import { createConditions } from './conditions.js';
import { checkControlGates } from './control-gates.js';
import { warnProseDirectives } from './directive-warnings.js';
import { indexDocument } from './document-index.js';
import { parseDocument } from './document-program.js';
import { createDocumentRenderer } from './document-renderer.js';
import { at, createCalcReporter, createReporter } from './document-report.js';
import { readModuleSnapshot, type ModuleSnapshot } from './module-snapshot.js';
import { limitNesting } from './nesting.js';
import { groupControls, labelSource, markCellDirectives, markHighlightCode } from './plugin-helpers.js';
import { listInputs } from './program-inputs.js';
import { checkQuizAnswers } from './quiz-answers.js';
import { validateQuizGroups } from './quiz-groups.js';
import { bindQuizSeeds, createQuizInputProblem } from './quiz-inputs.js';
import { captureQuizManifest, type QuizManifest } from './quiz-manifest.js';
import { publishQuiz } from './quiz-publish.js';
import { checkQuestionContent } from './quiz-question-check.js';
import { renderQuizNodes } from './quiz-render.js';
import { fasterSetextHeadings } from './setext-headings.js';
import { warnStrayFences } from './stray-fences.js';
import { warnUnquotedAttributes } from './unquoted-attributes.js';

export type { CalcBlock } from './calc-blocks.js';

export type ActiveOptions = {
  /** Public, host-authorized snapshot from prepareModules. Every block is sent to readers. */
  modules?: ModuleSnapshot;
  /** Prepare validated quiz metadata without changing HTML or enabling runtime controls. */
  quizManifest?: boolean;
  /** Locale for formatting values (default: the runtime's). */
  locale?: string;
  /** Mark small ordinary Python fences for optional static browser highlighting by a trusted host. */
  highlightCode?: boolean | 'viewport';
  /** Keep calc blocks in the output as code (an author's view). Default false: readers don't see them. */
  showCalc?: boolean;
  limits?: Limits;
};

/** What the plugin leaves on `file.data.active`. `unfinished`: the page's step limit stopped some of its calculations (#661). */
export type ActiveData = { blocks: CalcBlock[]; program: Program; quiz?: QuizManifest; selections?: readonly string[]; unfinished?: true };

declare module 'vfile' {
  interface DataMap { active: ActiveData }
}

/**
 * remark plugin: collects ```calc blocks into one program, turns :input/:value directives into
 * controls and views showing default values, marks {{…}} in math, and adds callouts and :::details.
 * Limits how deep the Markdown nests (#670). Use after remark-directive and remark-math. Diagnostics are vfile messages with document positions.
 */
export function remarkActive(this: Processor | void, options: ActiveOptions = {}) {
  if (this) {
    limitNesting(this);
    fasterSetextHeadings(this);
    ignoreByteOrderMark(this);
  }
  const transform = activeTransform(options);
  // All the calculations of one render share a step limit (#661).
  return (tree: Root, file: VFile): void => withinPage(options.limits, () => {
    transform(tree, file);
    if (pageStepsUsed() >= 1 && file.data.active) file.data.active.unfinished = true;
  });
}

/**
 * Drops a byte order mark, which some editors start a UTF-8 file with, before anything counts characters (#674). The
 * parser skips one itself, but its positions then no longer match the source that labels are read from.
 */
function ignoreByteOrderMark(processor: Processor): void {
  const parse = processor.parser;
  if (!parse) return;
  processor.parser = (document, file) => {
    const text = document.replace(/^\uFEFF+/, '');
    file.value = text;
    return parse(text, file);
  };
}

/**
 * What is read from the Markdown as written, before any directive is transformed: the quiz, if the host wants it, marks
 * on code and table cells, and warnings about likely mistakes.
 */
function prepareSource(tree: Root, file: VFile, options: ActiveOptions): ReturnType<typeof captureQuizManifest> | undefined {
  // The remark-rehype code handler carries hProperties to its <code>, so the mark stays on the
  // ordinary Python fence it belongs to, not just a language CSS class.
  if (options.highlightCode) markHighlightCode(tree, options.highlightCode === 'viewport');
  // Only a document with an escaped pipe can have one in a cell's directive label (#605).
  if (String(file.value).includes('\\|')) markCellDirectives(tree);
  const quiz = options.quizManifest ? captureQuizManifest(tree, node => labelSource(node as TextDirective, file)) : undefined;
  warnStrayFences(tree, file);
  warnUnquotedAttributes(tree, file);
  warnProseDirectives(tree, file);
  return quiz;
}

/** Renders the active parts of one document. Every check reads the document as written before the walk changes it. */
function activeTransform(options: ActiveOptions) {
  return (tree: Root, file: VFile): void => {
    const quiz = prepareSource(tree, file, options);
    const report = createReporter(file);
    const reject = () => { tree.children = []; };

    const modules = readModuleSnapshot(options.modules, options.limits);
    if ('problem' in modules) {
      report({ message: modules.problem, severity: 'error' }, undefined);
      return reject();
    }
    const structure = validateQuizGroups(tree);
    const index = indexDocument(tree);
    const calc = takeCalcBlocks(tree, {
      source: String(file.value), before: modules.blocks.length, keep: !!options.showCalc, isConditional: node => index.enclosing(node).length > 0,
    });
    const blocks = [...modules.blocks, ...calc.blocks];
    const { program, selections } = parseDocument({ file, blocks, modules: modules.names, controls: index.controls, options });
    for (const { message, node } of [...structure, ...index.problems, ...calc.problems]) report({ message, severity: 'error' }, at(node));
    const reportCalc = createCalcReporter({ report, modules: modules.names, placeOf: calc.placeOf });
    // Reject the whole snapshot and document together. In particular, never embed
    // oversized Calc sources for the browser to parse again under different limits.
    if (modules.names.size && program.diagnostics.some(d => d.severity === 'error')) {
      program.diagnostics.forEach(reportCalc);
      return reject();
    }
    const session = createSession(program, options.limits);
    const active: ActiveData = file.data.active = { blocks, program, ...(selections.length ? { selections } : {}) };

    // Quizzes are checked as written, before hidden branches are removed.
    const inputs = listInputs(program);
    const inputProblem = createQuizInputProblem(program, inputs);
    checkQuestionContent(tree, { file, session, limits: options.limits, index, inputs, inputProblem, report });
    const seeds = bindQuizSeeds({ file, program, inputs, submits: index.submits, controls: index.controls, report });
    checkQuizAnswers(index.answers, { file, session, inputProblem, report });
    program.diagnostics.forEach(reportCalc);

    const conditions = createConditions(index);
    const quizNodes = quiz && 'nodes' in quiz ? quiz.nodes : undefined;
    const renderer = createDocumentRenderer({ file, options, program, session, inputs, seeds, quizNodes, conditions, report });
    renderer.render(tree);
    renderer.checkOptionRanges(index.controls);
    checkControlGates({
      file, program, session, maxSteps: options.limits?.maxSteps, index, conditions, disabledCheck: renderer.disabledCheck, showError: renderer.showError, report,
    });
    conditions.insertNotes();

    const manifest = quiz && publishQuiz(quiz, { session, inputProblem, hasErrors: () => file.messages.some(message => message.ruleId !== 'warning'), report });
    if (manifest) active.quiz = manifest;
    if (quizNodes) renderQuizNodes(tree, quizNodes, manifest !== undefined, renderer.restoreSource);

    // Remove proven-false subtrees before rehype/KaTeX/serialization; no descendant controls,
    // bindings or condition-error placeholders survive.
    conditions.removeOmitted();
    // Runs of standalone controls share one grid so their boxes line up (#189); done last, after omissions.
    groupControls(tree);
  };
}
