import { CODE_HIGHLIGHT_LIMITS, VIEWPORT_HIGHLIGHT_LIMITS, highlightBytes } from './highlight.js';
import { optionRows, type ChoiceOption } from './option-rows.js';
import { normalizeSelection } from './selection.js';
import { captureQuizManifest, type QuizManifest } from './quiz-manifest.js';
import { validateQuizGroups } from './quiz-groups.js';
import { renderQuizNode } from './quiz-render.js';
import { warnStrayFences } from './stray-fences.js';
import { warnUnquotedAttributes } from './unquoted-attributes.js';
import { checkWhenControls, type WhenCheck } from './when-check.js';
import { MAX_GRID, MAX_GRID_CELLS, MAX_MARKS, MAX_NUMBERLINE_ITEMS, SHAPE_ARGS, SHAPE_LABEL, SHAPE_NAMES, colorOf, gridFilled, numberLine, shapeDrawing, shapeProblem, shapeText, ticksOf, type Mark, type ShapeKind } from './visuals.js';
import { BAR_DIRECTIONS, BAR_LABELS, BAR_STACKS, MAX_BAR_ITEMS, MAX_BARS, MAX_SEGMENTS, MAX_SLICES, NOTHING_SHOWN, MISSING_TEXT, PIE_LABELS, STACK_LABELS, barState, barTextHidden, barTexts, parseSliceColor, pieState, pieTexts, shownBy, sliceColor, stackState, stackTexts, type BarDirection, type BarLabels, type BarStack, type NumberResult, type PieLabels, type StackLabels } from './chart.js';
import { withinPage, pageStepsUsed, DEFAULT_LIMITS, MAX_ARRAY_INPUT_LENGTH, ROW, validText, checkConstraint, type InputConstraint, structuredInputsRead, createSession, formatDomain, scoreQuizGroup, formatNumber, parse, parseFormat, suggestion, type CompiledMissingExpression, type CompiledRows, type DisplayResult, type Diagnostic, type Format, type Limits, type PreparedModules, type Program, type Result, type RowsResult, type RowsSpec, type ScalarResult } from '@vchernoy/calc';

import type { Element, ElementContent } from 'hast';
import type { Code, Paragraph, Parent, Root, RootContent } from 'mdast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import type { InlineMath, Math } from 'mdast-util-math';
import { toString } from 'mdast-util-to-string';
import type { Processor } from 'unified';
import type { VFile } from 'vfile';
import { blockSpaceHint, DEEPEST_TEX_VALUE, MAX_TEX_DEPTH, scanPlaceholders, substitute, TEX_MAY_BE_TOO_DEEP, TEX_TOO_DEEP, texDepth, texMacro, texMacroMessage, texLogging, texLoggingMessage } from './tex.js';
import { FLOW_DIRECTIONS, FLOW_ID, FLOW_SHAPES, MAX_FLOW_EDGES, MAX_FLOW_LABEL, MAX_FLOW_NODES, MAX_FLOW_PLACEHOLDERS, flowEdgesAttribute, flowLayout, flowPorts, type FlowDirection, type FlowEdgeCells, type FlowShape } from './flow.js';
import { limitNesting } from './nesting.js';
import { fasterSetextHeadings } from './setext-headings.js';
import { numericBinding } from './numeric-binding.js';
import { STRING_OUTPUT_LIMIT, StringOutput, GENERATOR_KEYS, MAX_COLUMNS, MAX_ROWS, MAX_SERIES, MAX_TABLE_CELLS, MAX_UNIT_LENGTH, barsCells, barsLabelCells, barsMissingCells, generatedBars, generatedLine, generatedTable, lineCells, rowCapacity, rowsSource, cellText, cellUnits, toneCells, unitFits, unitText, type BarsTemplate, type CellTone, type CellUnits, type RowsSource, type LabelPart, type LineTemplate, type Piece } from './generator.js';

/** A generated control's attributes, checked (#365, #517). */
type Generator = RowsSource & { until?: string; limit: number; every: number };

export type ActiveOptions = {
  /** Public, host-authorized snapshot from prepareModules. Every block is sent to readers. */
  modules?: Extract<PreparedModules, { ok: true }>;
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

/** `line`: the document line where the block's text starts (after the opening fence). */
export type CalcBlock = { id: string; text: string; line?: number };

/** What the plugin leaves on `file.data.active`. `unfinished`: the page's step limit stopped some of its calculations (#661). */
export type ActiveData = { blocks: CalcBlock[]; program: Program; quiz?: QuizManifest; selections?: readonly string[]; unfinished?: true };

declare module 'vfile' {
  interface DataMap { active: ActiveData }
}

const CALLOUTS: Record<string, string> = {
  note: 'Note', tip: 'Tip', warning: 'Warning', danger: 'Danger', important: 'Important', exercise: 'Exercise',
};

type Directive = TextDirective | LeafDirective | ContainerDirective;
/**
 * A chart title or item label (#240): its current text (for text alternatives), its name in messages (a live label's
 * source, #392), an identity for comparisons, and its markup.
 */
type ChartLabel = { text: string; name: string; key: string; content: ElementContent[] };
type ControlDirective = Directive;

/** For an expression whose value is shown, never decided on: a missing number (#547) is then a result, not an error. */
const SHOWS_MISSING = { missing: true } as const;
/** The attributes :value reads (#635); others are reported and ignored. */
const VALUE_KEYS = ['format', 'prefix', 'suffix', 'good', 'bad'];
/** Container names an author may expect after :::when; none of them exists (#635). */
const ELSE_NAMES = new Set(['else', 'elif', 'elseif', 'otherwise']);
const isChoice = (node: { type: string; name?: string }) => node.type === 'containerDirective' && (node.name === 'select' || node.name === 'radio' || node.name === 'checkbox');
const isRenderedControl = (node: ControlDirective) => node.data?.hName === 'label' || node.data?.hName === 'fieldset'
  || (node.data?.hName === 'p' && (node.data.hProperties?.className as string[] | undefined)?.includes('active-control') === true);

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

function activeTransform(options: ActiveOptions) {
  return (tree: Root, file: VFile): void => {
    // Mark original, ordinary Python fences before any directive transforms. The
    // remark-rehype code handler carries hProperties to its <code>, so metadata
    // stays attached to the originating node, not just a language CSS class.
    if (options.highlightCode) markHighlightCode(tree, options.highlightCode === 'viewport');
    // Only a document with an escaped pipe can have one in a cell's directive label (#605).
    if (String(file.value).includes('\\|')) markCellDirectives(tree);
    const quiz = options.quizManifest ? captureQuizManifest(tree, node => labelSource(node as TextDirective, file)) : undefined;
    // Quiz directives stay in the tree until validation decides between controls and source text.
    const quizNodes = quiz && 'nodes' in quiz ? quiz.nodes : undefined;
    warnStrayFences(tree, file);
    warnUnquotedAttributes(tree, file);
    const blocks: CalcBlock[] = [];
    // The runtime restores positional calc-N IDs from data-active-calc. Use those same
    // IDs on the server, keeping module IDs only for the author's diagnostics.
    const moduleIds = new Map<string, string>();
    if (options.modules !== undefined) {
      const snapshot = options.modules;
      const invalid = (reason = 'Expected a successful public Calc module snapshot from prepareModules') => {
        const message = file.message(reason);
        message.source = 'active-md';
        message.ruleId = 'error';
        tree.children = [];
      };
      if (snapshot?.ok !== true || !Array.isArray(snapshot.blocks) || !Object.isFrozen(snapshot.blocks)) return invalid();
      if (snapshot.blocks.length > (options.limits ?? DEFAULT_LIMITS).maxDefinitions)
        return invalid('too many definitions in the module snapshot');
      for (const block of snapshot.blocks) {
        if (!Object.isFrozen(block) || typeof block?.id !== 'string' || !block.id.startsWith('module:') || typeof block.text !== 'string' ||
            !block.text.startsWith(`module ${block.id.slice(7)} {\n`) || !block.text.endsWith('\n}')) return invalid();
        const id = `calc-${blocks.length + 1}`;
        blocks.push({ id, text: block.text, line: 1 });
        moduleIds.set(id, block.id);
      }
    }
    const blockStart = new Map<string, number>();
    /** Per block, the number of source characters (indentation, "> ") Markdown removed before each line. */
    const blockIndent = new Map<string, number[]>();
    const sourceLines = String(file.value).split(/\r?\n/);
    const ancestors = new WeakMap<object, ContainerDirective[]>();
    const questionContent = new WeakSet<object>();
    const whenNodes: ContainerDirective[] = [];
    const controlNodes: ControlDirective[] = [];
    const disabledChecks = new Map<ControlDirective, WhenCheck>();
    const answerNodes: TextDirective[] = [];
    const submitNodes: LeafDirective[] = [];
    const structural: { message: string; node: { position?: Root['position'] } }[] = validateQuizGroups(tree);
    const mark = (parent: Parent, enclosing: ContainerDirective[], inQuestion = false): void => {
      for (const node of parent.children) {
        ancestors.set(node, enclosing);
        if (inQuestion) questionContent.add(node);
        if (isChoice(node) || (node.type === 'textDirective' && node.name === 'input') ||
          ((node.type === 'textDirective' || node.type === 'leafDirective') && (node.name === 'edit' || node.name === 'slider' || node.name === 'checkbox'))) controlNodes.push(node as ControlDirective);
        if (node.type === 'textDirective' && node.name === 'answer') answerNodes.push(node);
        if (node.type === 'leafDirective' && node.name === 'quiz-submit') submitNodes.push(node);
        const isWhen = node.type === 'containerDirective' && node.name === 'when';
        if (isWhen) whenNodes.push(node as ContainerDirective);
        if (isWhen && enclosing.length >= 8) structural.push({ message: 'when nesting exceeds the depth limit (8)', node });
        if ('children' in node) mark(node as Parent, isWhen ? [...enclosing, node as ContainerDirective] : enclosing, inQuestion || (node.type === 'containerDirective' && node.name === 'question'));
      }
    };
    mark(tree, []);
    walk(tree, (node, parent, index) => {
      if (node.type !== 'code' || (node as Code).lang !== 'calc') return;
      if (ancestors.get(node)?.length) {
        structural.push({ message: "calc blocks can't be inside :::when; definitions are global, use if()", node });
        parent.children.splice(index, 1);
        return index;
      }
      const id = `calc-${blocks.length + 1}`;
      // The block's text starts on the line after the opening fence.
      const first = (node.position?.start.line ?? 1) + 1;
      blocks.push({ id, text: (node as Code).value, line: first });
      blockStart.set(id, first);
      blockIndent.set(id, (node as Code).value.split('\n').map((text, i) => {
        const line = sourceLines[first - 1 + i] ?? '';
        return text && line.endsWith(text) ? line.length - text.length : 0;
      }));
      // Shown as an ordinary `language-calc` code block.
      if (options.showCalc) return;
      parent.children.splice(index, 1);
      return index;
    });

    // A selection binding applies before the first formula, even if its control occurs later.
    const bindings = new Map<string, typeof normalizeSelection>();
    for (const node of controlNodes) {
      if (node.type === 'containerDirective' && (node.name === 'checkbox' || (node.name === 'select' && node.attributes?.multiple !== undefined))) {
        bindings.set(controlName(node), normalizeSelection);
      }
    }
    const program = parse(blocks, options.limits, bindings, options.locale);
    let textLimitReported = false;
    const report = (d: Pick<Diagnostic, 'message' | 'severity'>, place: { line: number; column: number } | undefined) => {
      if (d.message.endsWith(STRING_OUTPUT_LIMIT)) {
        if (textLimitReported) return;
        textLimitReported = true;
      }
      const m = file.message(d.message, place ? { place } : undefined);
      m.source = 'active-md';
      // The page's step limit (#661) stops a display, not the document: a quiz on the same page still works.
      m.ruleId = pageStepsUsed() >= 1 && d.message.includes('the page took too many steps (limit ') ? 'warning' : d.severity;
    };
    for (const d of structural) report({ message: d.message, severity: 'error' }, at(d.node));
    const reportCalc = (d: Diagnostic) => {
      const moduleId = moduleIds.get(d.span.block);
      if (moduleId) {
        report({ ...d, message: `${moduleId}:${d.span.line}:${d.span.column}: ${d.message}` }, undefined);
        return;
      }
      const start = blockStart.get(d.span.block);
      const indent = blockIndent.get(d.span.block)?.[d.span.line - 1] ?? 0;
      report(d, start === undefined ? undefined : { line: start + d.span.line - 1, column: d.span.column + indent });
    };
    // Reject the whole snapshot and document together. In particular, never embed
    // oversized Calc sources for the browser to parse again under different limits.
    if (moduleIds.size && program.diagnostics.some(d => d.severity === 'error')) {
      program.diagnostics.forEach(reportCalc);
      tree.children = [];
      return;
    }
    const session = createSession(program, options.limits);
    // Keep invalid selection defaults invalid on mount even when no control was rendered.
    const selections = [...bindings.keys()].filter(name => program.names.get(name)?.kind === 'array');
    file.data.active = { blocks, program, ...(selections.length ? { selections } : {}) };
    const inputNames = new Set(program.inputs.map(input => input.name));
    const arrayInputNames = new Set((program.arrayInputs ?? []).map(input => input.name));
    const textInputs = new Map(program.textInputs?.map(input => [input.name, input]));
    /** The inputs one :edit, :slider or :input can hold, for its unknown-input hint. */
    const controlInputs = new Set([...inputNames, ...textInputs.keys()]);
    const inputDependent = new Set([...inputNames, ...arrayInputNames, ...textInputs.keys()]);
    for (const def of program.definitions) if (def.kind === 'input' && def.record) inputDependent.add(def.name);
    /** Quiz snapshots copy numeric inputs only (#86, #578). */
    const quizStructuredProblem = (deps: ReadonlySet<string>): string | undefined => {
      const name = structuredInputsRead(program, deps)[0];
      return name === undefined ? undefined : `quizzes can't read the ${program.records?.has(name) ? 'record' : textInputs.has(name) ? 'string' : 'array'} input "${name}" yet`;
    };
    const checkQuizDisplay = (node: { position?: Root['position'] }, deps: ReadonlySet<string>): void => {
      if (!questionContent.has(node)) return;
      const problem = quizStructuredProblem(deps);
      if (problem) report({ message: `quiz question: ${problem}`, severity: 'error' }, at(node));
    };
    /** Chart labels render source placeholders around inline :value spans, not child math. */
    const checkQuizChartLabel = (label: LeafDirective | Paragraph, where: RootContent): boolean => {
      const values: TextDirective[] = [];
      labelValues(label, values);
      const source = labelSource(label, file);
      if (source.length > Math.min(4096, (options.limits ?? DEFAULT_LIMITS).maxSourceLength)) return true;
      const base = label.children[0]?.position?.start.offset ?? 0;
      const texts: string[] = [];
      let cursor = 0;
      for (const value of values) {
        texts.push(source.slice(cursor, (value.position?.start.offset ?? base) - base));
        cursor = (value.position?.end.offset ?? base) - base;
      }
      texts.push(source.slice(cursor));
      const scans = texts.map(text => scanPlaceholders(text, { escapes: true }));
      if (scans.some(scan => scan.unclosed !== undefined || scan.malformed !== undefined)
        || scans.reduce((count, scan) => count + scan.matches.length, values.length) > 256) return true;
      const bindings = scans.flatMap(scan => scan.matches.map(match => numericBinding(match.source.trim())));
      if (bindings.some(binding => binding.problem)) return true;
      const compiled = bindings.map(binding => session.compileDisplay(binding.expression, 'quiz-display', undefined, SHOWS_MISSING));
      // A bad placeholder makes the whole label literal, including earlier inline values.
      if (compiled.some((binding, i) => binding.diagnostics.length || (binding.string && bindings[i]!.format))) return true;
      for (const binding of compiled) checkQuizDisplay(where, binding.deps);
      for (const value of values) {
        const attrs = value.attributes ?? {};
        if (Object.keys(attrs).some(key => key !== 'format') || typeof parseFormat(attrs.format ?? undefined) === 'string') continue;
        const binding = session.compileDisplay(labelSource(value, file).trim(), 'quiz-display', undefined, SHOWS_MISSING);
        if (!binding.diagnostics.length && !(binding.string && attrs.format !== undefined)) checkQuizDisplay(value, binding.deps);
      }
      return true;
    };
    // Check original question content before source restoration or hidden-branch pruning.
    walk(tree, (node, parent, index) => {
      if (!questionContent.has(node)) return undefined;
      // Unknown containers restore their entire source rather than rendering title/body children.
      if (node.type === 'containerDirective' && !Object.hasOwn(CALLOUTS, node.name)
        && !['question', 'when', 'pie', 'bars', 'table', 'line', 'flow', 'numberline', 'checkbox', 'checkboxes', 'controls', 'radio', 'select', 'details'].includes(node.name)) return index + 1;
      // Unknown inline directives restore their entire source rather than rendering children.
      if (node.type === 'textDirective' && !['input', 'edit', 'slider', 'value', 'mark', 'meter', 'answer'].includes(node.name)) return index + 1;
      if ((node.type === 'textDirective' || node.type === 'leafDirective')
        && ['radio', 'checkbox', 'select'].includes(node.name)) return index + 1;
      if (node.type === 'containerDirective' && (node.name === 'checkbox' || (node.name === 'select' && node.attributes?.multiple !== undefined))) {
        const name = controlName(node);
        if (arrayInputNames.has(name)) checkQuizDisplay(node, new Set([name]));
        // The control reads its selection; its labels use constant rendering.
        return index + 1;
      }
      if ((node.type === 'containerDirective' && ['select', 'radio'].includes(node.name)) ||
          ((node.type === 'leafDirective' || node.type === 'textDirective') && node.name === 'edit')) {
        const name = controlName(node);
        if (textInputs.has(name)) checkQuizDisplay(node, new Set([name]));
      }
      if (node.type === 'containerDirective' && node.name === 'when') {
        const label = node.children[0];
        const expression = label?.type === 'paragraph' && label.data?.directiveLabel ? labelSource(label, file).trim() : '';
        if (expression) checkQuizDisplay(node, session.compile(expression, 'quiz-display').deps);
      }
      if (node.type === 'containerDirective' && ['table', 'bars', 'line'].includes(node.name)) {
        const { from, next, rows: list, until } = node.attributes ?? {};
        const filled = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
        // from= and next=, or rows= (#517) after an optional from=, as the control itself accepts them.
        const source: RowsSource | undefined = list !== undefined
          ? filled(list) && next === undefined && (from === undefined || filled(from)) ? { ...(from !== undefined ? { from } : {}), rows: list } : undefined
          : list === undefined && filled(from) && filled(next) ? { from, next } : undefined;
        if (source && (until === undefined || filled(until))) {
          const spec = (cells: string[]) => ({ ...source, ...(until !== undefined ? { until } : {}), cells });
          const rows = session.compileRows(spec([]));
          if (!rows.problems.length) {
            checkQuizDisplay(node, rows.deps);
            // An array-dependent chain is already reported at the container; don't repeat it for cells.
            if (!quizStructuredProblem(rows.deps)) {
              const checkCell = (value: unknown, where: ContainerDirective | LeafDirective, missing = 0): void => {
                if (typeof value !== 'string' || !value.trim()) return;
                const cell = session.compileRows({ ...spec([value]), displayColumns: node.name === 'table' && where.type === 'leafDirective' ? 1 : 0, missing });
                if (!cell.problems.length) checkQuizDisplay(where, cell.deps);
              };
              if (node.name === 'table') checkCell(node.attributes?.sortBy, node);
              if (node.name === 'line') checkCell(node.attributes?.x, node, 1);
              for (const child of node.children) {
                if (child.type !== 'leafDirective') continue;
                const names = node.name === 'table' ? ['col'] : node.name === 'line' ? ['series'] : ['bar', 'segment'];
                if (!names.includes(child.name)) continue;
                checkCell(child.attributes?.value, child, 1);
                if (node.name === 'table') for (const key of ['good', 'bad']) checkCell(child.attributes?.[key], child);
                if (node.name === 'bars') checkCell(child.attributes?.show, child);
                if (node.name === 'bars' && child.name === 'bar') {
                  const scan = scanPlaceholders(labelSource(child, file).trim(), { escapes: true });
                  if (scan.unclosed !== undefined || scan.malformed !== undefined || scan.matches.length > MAX_FLOW_PLACEHOLDERS) continue;
                  const bindings = scan.matches.map(match => numericBinding(match.source.trim()));
                  if (bindings.some(binding => binding.problem)) continue;
                  const label = session.compileRows({ ...spec(bindings.map(binding => binding.expression)), displayColumns: bindings.length, missing: true });
                  if (!label.problems.length) checkQuizDisplay(child, label.deps);
                }
              }
            }
          }
        }
      }
      if (node.type === 'paragraph' && node.data?.directiveLabel && parent.type === 'containerDirective'
        && ['pie', 'line', 'bars'].includes((parent as ContainerDirective).name)) {
        if (checkQuizChartLabel(node, parent as ContainerDirective)) return index + 1;
      } else if (node.type === 'paragraph' && node.data?.directiveLabel && parent.type === 'containerDirective'
        && ['table', 'numberline', 'flow', 'radio', 'select', 'checkboxes', 'controls'].includes((parent as ContainerDirective).name)) {
        // These titles use constant-label rendering, not child math/directives.
        return index + 1;
      } else if (node.type === 'leafDirective' && node.name === 'col'
        && parent.type === 'containerDirective' && (parent as ContainerDirective).name === 'table') {
        // Table headers are constant labels; their cells were checked at the container.
        return index + 1;
      } else if (node.type === 'leafDirective' && node.name === 'option' && parent.type === 'containerDirective'
        && ['radio', 'select'].includes((parent as ContainerDirective).name)) {
        return index + 1;
      } else if ((node.type === 'leafDirective' || node.type === 'textDirective') && (node.name === 'edit' || node.name === 'slider')) {
        return index + 1;
      } else if (node.type === 'textDirective' && node.name === 'value') {
        checkQuizDisplay(node, session.compileDisplay(labelSource(node as TextDirective, file).trim(), 'quiz-display', undefined, SHOWS_MISSING).deps);
        for (const key of ['good', 'bad'] as const) {
          const expression = node.attributes?.[key];
          if (typeof expression === 'string' && expression.trim()) checkQuizDisplay(node, session.compile(expression.trim(), 'quiz-display').deps);
        }
      } else if (node.type === 'leafDirective' && parent.type === 'containerDirective'
        && ((node.name === 'slice' && (parent as ContainerDirective).name === 'pie')
          || ((node.name === 'bar' || node.name === 'segment') && (parent as ContainerDirective).name === 'bars'))) {
        const generated = (parent as ContainerDirective).name === 'bars'
          && Object.keys((parent as ContainerDirective).attributes ?? {}).some(key => GENERATOR_KEYS.includes(key));
        if (!generated) {
          for (const key of ['value', 'show'] as const) {
            const expression = node.attributes?.[key];
            if (typeof expression === 'string' && expression.trim()) checkQuizDisplay(node, session.compile(expression.trim(), 'quiz-display', undefined, SHOWS_MISSING).deps);
          }
        }
        // Generated labels are source/constant text, not child math/directives.
        if (generated) return index + 1;
        if (!Object.keys((parent as ContainerDirective).attributes ?? {}).some(key => GENERATOR_KEYS.includes(key))
          && checkQuizChartLabel(node, node)) return index + 1;
      } else if (node.type === 'leafDirective' && node.name === 'series'
        && parent.type === 'containerDirective' && (parent as ContainerDirective).name === 'line') {
        const expression = node.attributes?.show;
        if (typeof expression === 'string' && expression.trim()) checkQuizDisplay(node, session.compile(expression.trim(), 'quiz-display').deps);
        if (checkQuizChartLabel(node, node)) return index + 1;
      } else if (node.type === 'leafDirective' && (node.name === 'point' || node.name === 'range')
        && parent.type === 'containerDirective' && (parent as ContainerDirective).name === 'numberline') {
        for (const key of node.name === 'point' ? ['value'] : ['from', 'to']) {
          const expression = node.attributes?.[key];
          if (typeof expression === 'string' && expression.trim()) checkQuizDisplay(node, session.compile(expression.trim(), 'quiz-display').deps);
        }
        return index + 1;
      } else if (((node.type === 'leafDirective' || node.type === 'textDirective') && node.name === 'meter')
        || (node.type === 'leafDirective' && node.name === 'grid')) {
        const expression = node.attributes?.[node.name === 'meter' ? 'value' : 'filled'];
        if (typeof expression === 'string' && expression.trim()) checkQuizDisplay(node, session.compile(expression.trim(), 'quiz-display').deps);
        return index + 1;
      } else if (node.type === 'leafDirective' && Object.hasOwn(SHAPE_ARGS, node.name)) {
        for (const key of SHAPE_ARGS[node.name as ShapeKind]) {
          const expression = node.attributes?.[key];
          if (typeof expression === 'string' && expression.trim()) checkQuizDisplay(node, session.compile(expression.trim(), 'quiz-display').deps);
        }
        return index + 1;
      } else if (node.type === 'leafDirective' && (node.name === 'node' || node.name === 'edge')
        && parent.type === 'containerDirective' && (parent as ContainerDirective).name === 'flow') {
        const expression = node.attributes?.active;
        if (typeof expression === 'string' && expression.trim()) checkQuizDisplay(node, session.compile(expression.trim(), 'quiz-display').deps);
        const source = labelSource(node, file).trim();
        if (source.length <= MAX_FLOW_LABEL) {
          const scan = scanPlaceholders(source, { escapes: true });
          if (scan.unclosed === undefined && scan.malformed === undefined && scan.matches.length <= MAX_FLOW_PLACEHOLDERS) {
            const bindings = scan.matches.map(match => numericBinding(match.source.trim()));
            if (bindings.every(binding => !binding.problem)) {
              const compiled = bindings.map(binding => session.compile(binding.expression, 'quiz-display', undefined, SHOWS_MISSING));
              if (compiled.every(binding => !binding.diagnostics.length)) for (const binding of compiled) checkQuizDisplay(node, binding.deps);
            }
          }
        }
        // Flow labels render their source as plain text plus placeholders, never child math/directives.
        return index + 1;
      } else if (node.type === 'leafDirective' && node.name !== 'choice' && node.name !== 'quiz-submit') {
        // Remaining leaf forms restore literal source; quiz choices keep active label children.
        return index + 1;
      } else if (node.type === 'math' || node.type === 'inlineMath') {
        for (const match of scanPlaceholders((node as Math | InlineMath).value).matches) {
          checkQuizDisplay(node, session.compile(numericBinding(match.source.trim()).expression, 'quiz-display', undefined, SHOWS_MISSING).deps);
        }
      }
      return undefined;
    });
    for (const def of (program.source ?? program).definitions) {
      if ([...def.deps].some(name => inputDependent.has(name))) inputDependent.add(def.name);
    }
    let labelExpressions = 0;
    let applyBindings = 0;
    const actionKeys = ['apply', 'require', 'message'];
    let gridCells = 0;
    let numberlineItems = 0;
    let barItems = 0;
    let tableCells = 0;
    const textOutput = new StringOutput();
    // A reader can fill every text box with up to 4 KiB, even if its default is empty.
    let textEditors = 0;
    const boundSeeds = new Set<string>();
    for (const node of submitNodes) {
      const seed = node.attributes?.seed;
      if (seed === undefined) continue;
      if (typeof seed !== 'string' || !inputNames.has(seed)) {
        // A seed input whose declaration failed has its own error (#603).
        if (typeof seed === 'string' && program.broken.has(seed)) continue;
        report({ message: 'quiz seed must name a declared calc input', severity: 'error' }, at(node));
      } else if (boundSeeds.has(seed)) {
        report({ message: 'each quiz group must use its own seed input', severity: 'error' }, at(node));
      } else if (program.inputs.find(input => input.name === seed)?.domain) {
        // Variants draw whole numbers from the seed's range (#566 doesn't cover drawing from a list yet).
        report({ message: 'a quiz seed input can\'t have a finite domain yet; declare a range, such as in 0..20', severity: 'error' }, at(node));
      } else boundSeeds.add(seed);
    }
    for (const node of controlNodes) {
      if (boundSeeds.has(controlName(node))) {
        report({ message: 'quiz seed inputs cannot have reader-editable controls', severity: 'error' }, at(node));
      }
    }
    // Validate every authored answer before hidden branches are removed; do not grade it.
    for (const node of answerNodes) {
      const tolerance = node.attributes?.tolerance;
      if (tolerance !== undefined && (typeof tolerance !== 'string' || !tolerance.trim() ||
          !Number.isFinite(Number(tolerance)) || Number(tolerance) < 0)) {
        report({ message: 'quiz answer tolerance must be a finite nonnegative number', severity: 'error' }, at(node));
      }
      const relative = node.attributes?.relative;
      if (relative !== undefined && relative !== null && relative !== '' && relative !== 'true' && relative !== 'false') {
        report({ message: 'quiz answer relative must be a boolean flag (true or false)', severity: 'error' }, at(node));
      }
      const expression = labelSource(node, file).trim();
      const compiled = session.compile(expression, 'quiz-answer');
      for (const diagnostic of compiled.diagnostics) {
        report({ message: `quiz answer: ${diagnostic.message}`, severity: diagnostic.severity }, at(node));
      }
      const arrayProblem = quizStructuredProblem(compiled.deps);
      if (arrayProblem) report({ message: `quiz answer: ${arrayProblem}`, severity: 'error' }, at(node));
    }
    const visible = new WeakMap<object, boolean>();
    let whenId = 0;
    const whenExpressions = new Map<ContainerDirective, string>();
    const omitted: { parent: Parent; node: ContainerDirective }[] = [];
    const conditionErrors: { parent: Parent; node: Directive; error: Paragraph }[] = [];
    const isVisible = (node: object) => (ancestors.get(node) ?? []).every(a => visible.get(a) === true);
    program.diagnostics.forEach(reportCalc);

    /** The range of the first control of each input; later controls of the same input must match it. */
    const toggleNames = new Set<string>();
    const toggleRangeError = 'numeric controls sharing a checkbox input need min=0 max=1 step=1 (the range can come from calc)';
    const toggleDomainError = 'radio and select controls sharing a checkbox input must offer exactly 0 and 1';
    const generatedOptions = optionRows(program, session, inputDependent);
    type ChoiceValue = ChoiceOption['value'];
    const showChoice = (value: ChoiceValue) => typeof value === 'number' ? String(value)
      : JSON.stringify(value.length > 64 ? value.slice(0, 64) + '…' : value);
    const showDomain = (values: readonly ChoiceValue[]) =>
      '[' + values.slice(0, 10).map(showChoice).join(', ') + (values.length > 10 ? `, … ${values.length - 10} more` : '') + ']';
    /**
     * A control's option values against an input's finite calc domain (#566): an option outside it is
     * an error (returned), and a domain value no option offers is a warning (reported here).
     */
    const checkDomain = (node: ControlDirective, kind: string, name: string, domain: readonly ChoiceValue[] | undefined, offered: ReadonlySet<ChoiceValue>): string | undefined => {
      if (!domain) return undefined;
      const outside = [...offered].find(value => !domain.includes(value));
      if (outside !== undefined) return `${kind} option ${showChoice(outside)} is not in the calc domain of ${name}, ${showDomain(domain)}`;
      const missing = domain.filter(value => !offered.has(value));
      if (missing.length) report({ message: `${kind} offers no option for ${showDomain(missing)} in the calc domain of ${name}; readers can't choose ${missing.length === 1 ? 'it' : 'them'} here`, severity: 'warning' }, at(node));
      return undefined;
    };
    const choiceDomains = new Map<string, Set<ChoiceValue>>();
    const controlled = new Map<string, { lo: number | undefined; hi: number | undefined; binary: boolean; line: number | undefined }>();
    walk(tree, (node, parent, index) => {
      if (node.type === 'textDirective' || node.type === 'leafDirective' || node.type === 'containerDirective') {
        return directive(node as Directive, parent, index);
      }
      if (node.type === 'math' || node.type === 'inlineMath') math(node as Math | InlineMath);
      return undefined;
    });

    // Numeric peers may narrow the model range; every offered option must still fit.
    for (const node of controlNodes) {
      if (!isChoice(node) || !isRenderedControl(node)) continue;
      const name = controlName(node), range = controlled.get(name);
      if (range && [...(choiceDomains.get(name) ?? [])].some(value => typeof value === 'number' && (
        (range.lo !== undefined && value < range.lo) || (range.hi !== undefined && value > range.hi)))) {
        showError(node, `${node.name} options must fit the range of numeric controls sharing its input`);
      }
    }

    const whenIndexes = new Map(whenNodes.map((node, index) => [node, index]));
    const checks: WhenCheck[] = whenNodes.map(node => {
      const expression = whenExpressions.get(node) ?? '';
      return { expression, deps: session.compile(expression, 'when-check').deps };
    });
    const gates: ControlDirective[] = [...whenNodes];
    const controls = controlNodes.filter(isRenderedControl).map(node => {
      const ids = (ancestors.get(node) ?? []).map(a => whenIndexes.get(a)!);
      const gate = disabledChecks.get(node);
      if (gate) {
        ids.push(checks.length);
        checks.push(gate);
        gates.push(node);
      }
      return { name: controlName(node), ancestors: ids };
    });
    for (const problem of checkWhenControls(program, checks, controls, options.limits?.maxSteps)) {
      const node = gates[problem.index]!;
      if (problem.severity === 'error' && disabledChecks.has(node)) showError(node, problem.message);
      else report(problem, at(node));
    }
    for (const { parent, node, error } of conditionErrors) parent.children.splice(parent.children.indexOf(node as never), 0, error as never);

    if (quiz && !file.messages.some(message => message.ruleId !== 'warning')) {
      if ('problem' in quiz) report({ message: quiz.problem, severity: 'error' }, quiz.source);
      else {
        const conditions = new Map<string, { line: number; column: number }>();
        for (const group of quiz.manifest.groups) for (const condition of group.conditions) {
          if (!conditions.has(condition.expression)) conditions.set(condition.expression, condition.source);
        }
        for (const [expression, source] of conditions) {
          const compiled = session.compile(expression, 'quiz-condition');
          for (const diagnostic of compiled.diagnostics) {
            report({ message: `quiz condition: ${diagnostic.message}`, severity: diagnostic.severity }, source);
          }
          const arrayProblem = quizStructuredProblem(compiled.deps);
          if (arrayProblem) report({ message: `quiz condition: ${arrayProblem}`, severity: 'error' }, source);
        }
        for (const group of quiz.manifest.groups) {
          if (scoreQuizGroup(group.questions.map(question => ({ correct: false, points: question.points }))).kind === 'invalid') {
            report({ message: 'quiz group point totals must remain finite', severity: 'error' }, group.source);
          }
        }
        if (!file.messages.some(message => message.ruleId !== 'warning')) file.data.active.quiz = quiz.manifest;
      }
    }

    // Quiz controls render only with a published (error-free, opted-in) manifest; otherwise the
    // directives keep their literal source as before. Answers and correct flags never enter HTML.
    if (quizNodes) {
      const published = file.data.active.quiz !== undefined;
      walk(tree, (node, parent, index) => {
        const tag = quizNodes.get(node);
        if (!tag) return undefined;
        if (!published) return restoreSource(node as Directive, parent, index);
        renderQuizNode(node as ContainerDirective | LeafDirective | TextDirective, tag);
        return undefined;
      });
    }

    // Validate the original tree first, including structural errors in dead
    // branches. Remove proven-false subtrees before rehype/KaTeX/serialization;
    // no descendant controls, bindings or condition-error placeholders survive.
    for (const { parent, node } of omitted) {
      const index = parent.children.indexOf(node);
      if (index >= 0) parent.children.splice(index, 1);
    }
    // Runs of standalone controls share one grid so their boxes line up (#189); done last, after omissions.
    groupControls(tree);

    function at(node: { position?: { start: { line: number; column: number } } | undefined }) {
      return node.position ? { line: node.position.start.line, column: node.position.start.column } : undefined;
    }

    function showError(node: ControlDirective, message: string, source: ControlDirective = node): void {
      if (isVisible(node)) report({ message, severity: 'error' }, at(source));
      node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
    }

    /**
     * A control whose input=, or whose options=, names a declaration that failed (#603): the declaration's own error
     * is already reported, so don't add a second, misleading one. A note marks the place on the page.
     */
    function brokenNote(node: ControlDirective, name: string): boolean {
      if (!program.broken.has(name)) return false;
      node.children = [];
      node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ "${name}" has an error` }] };
      return true;
    }
    /** A checkbox switches a number between 0 and 1; a string input holds one of several texts (#603). */
    function stringToggle(name: string): string {
      return `${name} is a string input; use :::radio or :::select for a choice`;
    }

    // Store the expression on the same element as data-active-input, never on an option
    // or its label. Only the runtime evaluates it, in response to a reader action.
    function applyGuard(node: Directive) {
      const attrs = node.attributes;
      if (attrs?.require === undefined && attrs?.message === undefined) return undefined;
      return { require: attrs.require?.trim() ?? '', message: attrs.message?.trim() ?? '' };
    }
    function applyProps(node: Directive) {
      const expression = node.attributes?.apply?.trim();
      const guard = applyGuard(node);
      return expression ? { dataActiveApply: expression,
        ...(guard ? { dataActiveRequire: guard.require, dataActiveMessage: guard.message } : {}) } : {};
    }

    function directive(node: Directive, parent: Parent, index: number): number | undefined {
      if (quizNodes?.has(node)) return undefined;
      const attrs = node.attributes ?? {};
      if (node.type === 'containerDirective' && isChoice(node)) {
        for (const option of node.children) {
          if (option.type === 'leafDirective' && option.name === 'option' && actionKeys.some(key => option.attributes?.[key] !== undefined)) {
            showError(node, `put apply= and its guard on :::${node.name}, not on ::option`, option);
            node.children = [];
            return undefined;
          }
        }
      }
      const button = node.type === 'leafDirective' && node.name === 'button';
      const control = isChoice(node) || (node.type !== 'containerDirective' && ['edit', 'slider', 'checkbox'].includes(node.name));
      if (button || (actionKeys.some(key => attrs[key] !== undefined) && (control || node.name === 'input'))) {
        const fail = (message: string) => { showError(node, message); node.children = []; return undefined; };
        if (node.name === 'input') return fail('apply needs :edit or :slider instead of :input');
        if (button && Object.keys(attrs).some(key => !actionKeys.includes(key))) return fail('button accepts only apply=, require= and message=');
        const expression = attrs.apply?.trim();
        if (!expression) return fail(`${node.name} needs apply= with a Calc record expression`);
        if (++applyBindings > 256) return fail('too many apply bindings (limit 256)');
        const problem = session.checkApply(expression, button ? undefined : controlName(node), boundSeeds, applyGuard(node));
        if (problem) return fail(`apply: ${problem}`);
        if (button) {
          const title = controlLabel(node).trim();
          if (!title) return fail('button needs a nonempty bracket label');
          node.children = [];
          node.data = { hName: 'button', hProperties: { type: 'button', disabled: true, className: ['active-apply'], ...applyProps(node) },
            hChildren: [{ type: 'text', value: title }] };
          return undefined;
        }
      }
      if (node.type === 'containerDirective' && node.name === 'when') {
        const label = node.children[0];
        const expr = label?.type === 'paragraph' && label.data?.directiveLabel ? labelSource(label, file).trim() : '';
        if (label?.type === 'paragraph' && label.data?.directiveLabel) node.children.shift();
        whenExpressions.set(node, expr);
        const id = String(++whenId);
        const disabled = (ancestors.get(node)?.length ?? 0) >= 8;
        const allowed = isVisible(node) && !disabled;
        const c = !disabled ? session.compile(expr, 'when') : undefined;
        const r = allowed ? c?.evaluate() : undefined;
        const problem = allowed ? c?.diagnostics[0]?.message ?? (r?.kind === 'error' ? r.message : undefined) : undefined;
        if (problem) report({ message: `in :::when[${expr}]: ${problem}`, severity: 'error' }, at(node));
        const shown = allowed && r?.kind === 'value' && r.value !== 0;
        visible.set(node, shown);
        node.data = { hName: 'div', hProperties: { dataActiveWhen: expr, dataActiveWhenId: id, ...(c?.constant !== undefined ? { dataActiveWhenConstant: String(c.constant) } : {}), ...(disabled ? { dataActiveWhenDisabled: 'true' } : {}), hidden: !shown } };
        const error: Paragraph = { type: 'paragraph', data: { hName: 'span', hProperties: { dataActiveWhenError: id, className: ['active-condition-error'], hidden: !problem }, hChildren: [{ type: 'text', value: problem ? `⚠ ${problem}` : '' }] }, children: [] };
        if (c?.constant === 0 && !c.diagnostics.length) omitted.push({ parent, node });
        else conditionErrors.push({ parent, node, error });
        return undefined;
      }
      if (node.type === 'containerDirective' && node.name === 'pie') { pie(node); return undefined; }
      if (node.type === 'containerDirective' && node.name === 'bars') { bars(node); return undefined; }
      if (node.type === 'containerDirective' && node.name === 'table') { table(node); return undefined; }
      if (node.type === 'containerDirective' && node.name === 'line') { line(node); return undefined; }
      if (node.type === 'containerDirective' && node.name === 'flow') { flow(node); return undefined; }
      if (node.type === 'containerDirective' && node.name === 'numberline') { numberline(node); return undefined; }
      if ((node.type === 'leafDirective' || node.type === 'textDirective') && node.name === 'meter') { meter(node); return undefined; }
      if (node.type === 'leafDirective' && node.name === 'grid') { grid(node); return undefined; }
      if (node.type === 'leafDirective' && Object.hasOwn(SHAPE_ARGS, node.name)) { shape(node, node.name as ShapeKind); return undefined; }
      if (node.type === 'containerDirective' && (node.name === 'checkboxes' || node.name === 'controls')) { controlGroup(node); return undefined; }
      if (node.type !== 'containerDirective' && node.name === 'checkbox') {
        const grouped = node.type === 'leafDirective' && parent.type === 'containerDirective' && ['checkboxes', 'controls'].includes((parent as ContainerDirective).name);
        if (!grouped && arrayInputNames.has(controlName(node))) {
          report({ message: 'checkbox controls need the :::checkbox container form with ::option children', severity: 'warning' }, at(node));
          return restoreSource(node, parent, index);
        }
        if (node.type === 'textDirective' && !inputNames.has(controlName(node))) {
          if (brokenNote(node, controlName(node))) return undefined;
          if (textInputs.has(controlName(node))) { showError(node, stringToggle(controlName(node))); node.children = []; return undefined; }
          report({ message: 'checkbox input= must name a declared numeric calc input', severity: 'warning' }, at(node));
          return restoreSource(node, parent, index);
        }
        if (node.type === 'leafDirective' && !grouped) {
          report({ message: 'use :checkbox[label]{input=name} inline or place ::checkbox inside :::checkboxes', severity: 'warning' }, at(node));
          return restoreSource(node, parent, index);
        }
        toggle(node);
        return undefined;
      }
      if (node.type === 'containerDirective' && node.name === 'checkbox') { arrayChoice(node); return undefined; }
      if (node.type === 'containerDirective' && isChoice(node)) { choice(node); return undefined; }
      if (node.type === 'textDirective' && node.name === 'input') {
        // Legacy :input (#144): format= formats a slider's readout, as on :slider; a number box keeps its plain field.
        const spec = attrs.format;
        if (spec !== undefined && (attrs.widget ?? 'number') === 'number') showError(node, 'format on :input formats a slider\'s number (widget=slider); for a formatted number box use :edit{input=… format=…}');
        else if (spec !== undefined && typeof parseFormat(spec ?? undefined) === 'string') showError(node, parseFormat(spec ?? undefined) as string);
        else input(node, attrs);
        return undefined;
      }
      if ((node.type === 'textDirective' || node.type === 'leafDirective') && (node.name === 'edit' || node.name === 'slider')) {
        if (!attrs.input?.trim()) showError(node, `${node.name} needs input= naming a declared calc input`);
        else if (attrs.range !== undefined) showError(node, `${node.name} has no range attribute; give the range in calc, such as input n = 2 in 1..10, or narrow it with min= and max=`);
        else if (Object.keys(attrs).some(key => !['input', 'min', 'max', 'step', 'format', 'disabled', ...actionKeys, ...(node.name === 'slider' ? ['output'] : ['prefix', 'suffix', 'help'])].includes(key)))
          showError(node, node.name === 'slider'
            ? 'slider accepts only input, min, max, step, output, format, disabled, apply, require and message; labels go in brackets and defaults in calc'
            : 'edit accepts only input, min, max, step, format, prefix, suffix, help, disabled, apply, require and message; labels go in brackets and defaults in calc');
        else if (attrs.output !== undefined && attrs.output !== 'none') showError(node, `unknown output "${attrs.output ?? ''}" (use output=none to hide the slider's number)`);
        else if (attrs.output === 'none' && attrs.format !== undefined) showError(node, 'format has no effect with output=none; show the number with :value[…]{format=…} instead');
        else if (attrs.format !== undefined && typeof parseFormat(attrs.format ?? undefined) === 'string') showError(node, parseFormat(attrs.format ?? undefined) as string);
        else if (node.name === 'edit' && attrs.format !== undefined && !['int', 'fixed'].includes((parseFormat(attrs.format ?? undefined) as Format).kind))
          showError(node, `edit shows typed numbers as format=int or format=fixed:N, not "${attrs.format ?? ''}"`);
        else {
          const label = controlLabel(node).trim();
          input(node, { ...attrs, widget: node.name === 'slider' ? 'slider' : 'number' }, label || controlName(node),
            node.type === 'leafDirective' ? label || undefined : undefined);
        }
        return undefined;
      }
      if (node.type === 'textDirective' && node.name === 'value') { value(node, attrs); return undefined; }
      if (node.type === 'textDirective' && node.name === 'mark') {
        const colors = ['red', 'green', 'blue', 'orange', 'purple', 'gray'];
        if (Object.keys(attrs).some(key => key !== 'color')) showError(node, 'mark accepts only the color attribute');
        else if (!attrs.color || !colors.includes(attrs.color)) showError(node, 'mark color must be red, green, blue, orange, purple or gray');
        else node.data = { hName: 'span', hProperties: { className: ['active-mark', `active-mark-${attrs.color}`] } };
        return undefined;
      }
      if (node.type === 'containerDirective' && (Object.hasOwn(CALLOUTS, node.name) || node.name === 'details')) {
        container(node);
        return undefined;
      }
      if (node.name === 'radio' && node.type !== 'containerDirective') {
        report({ message: `${node.name} controls need the :::${node.name} container form with ::option children`, severity: 'warning' }, at(node));
      }
      // There is no :::else (#635): say so instead of leaving its fences on the page as text.
      if (node.type === 'containerDirective' && ELSE_NAMES.has(node.name)) {
        const previous = parent.children.slice(0, index).reverse().find(sibling => sibling.type !== 'html');
        const condition = previous?.type === 'containerDirective' && previous.name === 'when' ? whenExpressions.get(previous) : undefined;
        // `:::elif[c]` keeps its own condition: the block it meant is `not (previous) and (c)`.
        const label = node.children[0]?.type === 'paragraph' && node.children[0].data?.directiveLabel ? labelSource(node.children[0], file).trim() : '';
        const negated = `not (${condition ?? 'condition'})`;
        const example = `:::when[${label ? `${negated} and (${label})` : negated}]`;
        report({ message: `there is no :::${node.name}; add a second :::when with the negated condition, such as ${example}`, severity: 'warning' }, at(node));
      }
      // Anything else (":30" in "10:30" is not a directive, but "Note:this" is) goes back to its source text.
      return restoreSource(node, parent, index);
    }

    function restoreSource(node: Directive, parent: Parent, index: number): number {
      const source = sourceOf(node, file);
      const text: RootContent = { type: 'text', value: source };
      const replacement = node.type === 'textDirective' ? text : ({ type: 'paragraph', children: [{ type: 'text', value: source }] } satisfies Paragraph);
      parent.children.splice(index, 1, replacement as never);
      return index + 1;
    }

    // Keep each group’s rows in the walk so every
    // binding has its own source position and participates in the :::when control checks.
    function controlGroup(node: ContainerDirective): void {
      const toggles = node.name === 'checkboxes';
      const fail = (message: string) => { showError(node, message); node.children = []; };
      if (Object.keys(node.attributes ?? {}).length) return fail(toggles ? 'checkboxes takes no attributes; put input= on each ::checkbox' : 'controls takes no attributes');
      const label = node.children[0];
      const missing = `${node.name} needs a nonempty bracket label`;
      if (label?.type !== 'paragraph' || !label.data?.directiveLabel) return fail(missing);
      const title = controlLabel(label).trim();
      if (!title) return fail(missing);
      const children = node.children.slice(1);
      if (toggles) {
        if (!children.length || children.length > 256 || children.some(child => child.type !== 'leafDirective' || child.name !== 'checkbox'))
          return fail('checkboxes needs 1 to 256 ::checkbox[label]{input=name} children');
      } else {
        if (!children.length || children.length > 256) return fail('controls needs 1 to 256 rows');
        for (const child of children) {
          if (child.type === 'leafDirective' && ['edit', 'slider', 'checkbox'].includes(child.name)) continue;
          // Keep the ordinary chart/visual renderers and all of their own validation and limits.
          // A longer outer fence makes these direct children; never nest another controls group.
          if (child.type === 'containerDirective' && ['pie', 'bars', 'line', 'flow', 'numberline'].includes(child.name)) continue;
          if (child.type === 'leafDirective' && (['meter', 'grid'].includes(child.name) || Object.hasOwn(SHAPE_ARGS, child.name))) continue;
          if (child.type === 'paragraph') {
            // A native output is labelable. Only the original two-node result row becomes a label;
            // ordinary prose, emphasis, links and inline values remain paragraphs.
            const [text, result] = child.children;
            if (child.children.length === 2 && text?.type === 'text' && text.value.trim()
              && result?.type === 'textDirective' && result.name === 'value') {
              child.data = { hName: 'label', hProperties: { className: ['active-control', 'active-result'] } };
            } else if (child.children.length === 1 && text?.type === 'textDirective' && text.name === 'value') {
              return fail('controls needs a plain label before a standalone :value[expression]');
            }
            continue;
          }
          return fail('controls rows must be controls, labelled results, Markdown paragraphs or supported charts and visuals');
        }
      }
      label.children = [];
      label.data = { hName: 'legend', hChildren: [{ type: 'text', value: title }] };
      node.data = { hName: 'fieldset', hProperties: { className: [toggles ? 'active-input-toggles' : 'active-controls'] } };
    }

    function binaryDomain(domain: Set<ChoiceValue>): boolean {
      return domain.size === 2 && domain.has(0) && domain.has(1);
    }

    function toggle(node: TextDirective | LeafDirective): void {
      const name = controlName(node);
      const fail = (message: string) => { showError(node, message); node.children = []; };
      const def = program.inputs.find(input => input.name === name);
      if (!def && brokenNote(node, name)) return;
      if (!def) return fail(textInputs.has(name) ? stringToggle(name) : 'checkbox input= must name a declared numeric calc input');
      if (Object.keys(node.attributes ?? {}).some(key => key !== 'input' && !actionKeys.includes(key))) return fail('checkbox accepts only input=, apply=, require= and message=; defaults belong in calc');
      const title = controlLabel(node).trim();
      if (!title) return fail('checkbox needs a nonempty bracket label');
      if (def.default !== 0 && def.default !== 1) return fail('checkbox default must be 0 or 1');
      const outside = checkDomain(node, 'checkbox', name, def.domain, new Set([0, 1]));
      if (outside) return fail(outside);
      if (def.range && (def.range.min > 0 || def.range.max < 1)) return fail('checkbox input range must include both 0 and 1');
      const domain = choiceDomains.get(name);
      if (domain && !binaryDomain(domain)) return fail(toggleDomainError);
      if (controlled.get(name)?.binary === false) return fail(toggleRangeError);
      toggleNames.add(name);
      node.children = [];
      node.data = { hName: 'label', hProperties: { className: ['active-toggle'] }, hChildren: [
        { type: 'element', tagName: 'input', properties: { type: 'checkbox', dataActiveInput: name, ...applyProps(node), checked: def.default === 1 }, children: [] },
        { type: 'text', value: title },
      ] };
    }

    /** String options are literal directive values, even when they look like numbers or Calc names. */
    function readOption(option: ContainerDirective['children'][number], kind: string, strings: boolean, choices?: ReadonlySet<string>): ChoiceOption | string {
      if (option.type !== 'leafDirective' || option.name !== 'option') return `${kind} children must be ::option[label]{value=${strings ? 'text' : 'number'}}`;
      const raw = option.attributes?.value;
      if (typeof raw !== 'string' || (!strings && !raw.trim()) || Object.keys(option.attributes ?? {}).some(key => key !== 'value') || !labelText(option, file).trim()) {
        return strings ? 'each option needs a nonempty label and a string value only' : 'each option needs a nonempty label and finite numeric value only';
      }
      if (strings) {
        // Bound literal values before interpolating them into a label.
        if (!validText(raw)) return 'option needs a valid string up to 4096 UTF-8 bytes';
        warnLiteralName(option, raw, choices);
        const label = controlLabel(option, raw);
        if (!label.trim()) return 'each option needs a nonempty label';
        return { value: raw, label };
      }
      const value = constantControlValue(raw, 'option value');
      if (typeof value === 'string') return value;
      return { value: value === 0 ? 0 : value, label: controlLabel(option, value) };
    }

    /**
     * A string option's value is literal text, while a numeric option's value=NAME is evaluated (#603). Warn when
     * the unquoted text names a string constant with another value: the author probably meant that value.
     */
    function warnLiteralName(option: LeafDirective, raw: string, choices?: ReadonlySet<string>): void {
      if (!program.strings?.has(raw) || textInputs.has(raw)) return;
      const compiled = session.compileDisplay(raw, 'control-attribute');
      if (compiled.diagnostics.length || compiled.deps.size) return;
      const result = compiled.evaluate();
      if (result.kind !== 'string' || result.value === raw) return;
      // The input's domain lists the text and not the constant's value: the text is what was meant.
      if (choices?.has(raw) && !choices.has(result.value)) return;
      // value=VOO and value="VOO" are the same attribute; only the source after the label tells them apart.
      const from = option.children.at(-1)?.position?.end.offset, to = option.position?.end.offset;
      if (from === undefined || to === undefined || /^\s*\]\{\s*value\s*=\s*["']/.test(String(file.value).slice(from, to))) return;
      report({ message: `option value ${raw} is the literal text "${raw}", not the Calc value ${raw} (${showChoice(result.value)}); write value="${raw}" if the text is meant`, severity: 'warning' }, at(option));
    }

    /** The options of a choice control; a string is a problem, and undefined means a note is already in place. */
    function choiceOptions(node: ContainerDirective, kind: string, strings: boolean, constraint?: InputConstraint, domain?: readonly ChoiceValue[]): ChoiceOption[] | string | undefined {
      const options: ChoiceOption[] = [];
      if (node.attributes?.options !== undefined) {
        const source = node.attributes.options?.trim() ?? '';
        if (!program.rowShapes?.has(source) && brokenNote(node, source)) return undefined;
        const generated = generatedOptions(node, strings);
        if (typeof generated === 'string') return generated;
        options.push(...generated);
      } else {
        const children = node.children.slice(1);
        if (!children.length || children.length > MAX_ARRAY_INPUT_LENGTH) return `${kind} needs 1 to ${MAX_ARRAY_INPUT_LENGTH} options`;
        const choices = strings && domain ? new Set(domain as readonly string[]) : undefined;
        for (const child of children) {
          const option = readOption(child, kind, strings, choices);
          if (typeof option === 'string') return option;
          options.push(option);
        }
      }
      // Values that differ only in Unicode normalization look the same to a reader (#603): one warning per control.
      // Exact duplicates are an error at the control.
      const spelled = new Map<string, number>();
      let lookAlike = false;
      for (const [index, { value }] of options.entries()) {
        if (typeof value !== 'string') continue;
        if (!validText(value) || value.includes('\0') || /[\r\n]/.test(value)) return 'option needs a valid single-line string up to 4096 UTF-8 bytes';
        const problem = constraint && checkConstraint('option', value, constraint);
        if (problem) return problem;
        if (lookAlike) continue;
        const key = value.normalize('NFC'), first = spelled.get(key);
        if (first === undefined) spelled.set(key, index);
        else if (options[first]!.value !== value) {
          lookAlike = true;
          report({ message: `${kind} options ${first + 1} and ${index + 1} have values that are the same text after Unicode normalization (NFC) but are stored differently, so a reader can't tell them apart; keep one spelling`, severity: 'warning' }, at(node));
        }
      }
      return options;
    }

    function choice(node: ContainerDirective): void {
      const attrs = node.attributes ?? {};
      const name = controlName(node);
      const fail = (message: string) => { showError(node, message); node.children = []; };
      const allowed = node.name === 'select' ? ['input', 'options', 'size', 'multiple', ...actionKeys] : ['input', 'options', ...actionKeys];
      if (Object.keys(attrs).some(key => !allowed.includes(key))) return fail(`${node.name} accepts only ${allowed.join(', ')}; defaults belong in calc`);
      if (attrs.size !== undefined && (!/^[1-9][0-9]{0,2}$/.test(attrs.size ?? '') || Number(attrs.size) > 256)) {
        return fail('select size must be an integer from 1 to 256');
      }
      if (attrs.multiple !== undefined) {
        if (attrs.multiple !== '') return fail('use multiple without a value for an array input');
        return arrayChoice(node);
      }
      const textInput = textInputs.get(name);
      const def = textInput ?? program.inputs.find(input => input.name === name);
      if (!def && brokenNote(node, name)) return;
      if (!def) return fail(arrayInputNames.has(name) ? `"${name}" is an array input; a ${node.name} edits one ${program.stringArrays?.has(name) ? 'string' : 'number'}, so use :::checkbox` : `${node.name} input= must name a declared calc input`);
      const label = node.children[0];
      const hasLabel = label?.type === 'paragraph' && label.data?.directiveLabel;
      const title = hasLabel ? controlLabel(label).trim() : '';
      if (!title) return fail(`${node.name} needs a nonempty bracket label`);
      const options = choiceOptions(node, node.name, !!textInput, textInput?.constraint, textInput?.choices);
      if (!options) return;
      if (typeof options === 'string') return fail(options);
      const domain = new Set<ChoiceValue>();
      const children: ElementContent[] = [];
      for (const { value, label } of options) {
        if (domain.has(value)) return fail(`${node.name} option values must be unique`);
        if (typeof value === 'number' && !def.domain && def.range && (value < def.range.min || value > def.range.max)) return fail(`${node.name} option is outside the calc input range`);
        domain.add(value);
        const text = { type: 'text' as const, value: label };
        if (node.name === 'radio') {
          children.push({ type: 'element', tagName: 'label', properties: {}, children: [
            { type: 'element', tagName: 'input', properties: { type: 'radio', value: String(value), checked: value === def.default }, children: [] },
            text,
          ] });
        } else {
          children.push({ type: 'element', tagName: 'option', properties: { value: String(value), selected: value === def.default }, children: [text] });
        }
      }
      if (!domain.has(def.default)) return fail(`${node.name} options must contain the calc default`);
      const outside = checkDomain(node, node.name, name, textInput?.choices ?? def.domain, domain);
      if (outside) return fail(outside);
      if (toggleNames.has(name) && !binaryDomain(domain)) return fail(toggleDomainError);
      const previous = choiceDomains.get(name);
      if (previous && (previous.size !== domain.size || [...domain].some(value => !previous.has(value)))) return fail(node.name === 'select' ? 'selects sharing an input must have the same option values' : 'radio and select controls sharing an input must have the same option values');
      choiceDomains.set(name, domain);
      node.children = [];
      if (node.name === 'radio') {
        node.data = { hName: 'fieldset', hProperties: { className: ['active-input-radio'], dataActiveInput: name, ...applyProps(node) }, hChildren: [
          { type: 'element', tagName: 'legend', properties: {}, children: [{ type: 'text', value: title }] },
          ...children,
        ] };
        return;
      }
      renderSelect(node, name, title, children);
    }

    function renderSelect(node: ContainerDirective, name: string, title: string, children: ElementContent[]): void {
      const { size, multiple } = node.attributes ?? {};
      setControl(node, { type: 'element', tagName: 'label', properties: { className: ['active-input', 'active-input-select'] }, children: [
        { type: 'element', tagName: 'span', properties: { className: ['active-input-label'] }, children: [{ type: 'text', value: title }] },
        { type: 'element', tagName: 'select', properties: { dataActiveInput: name, ...applyProps(node), ariaLabel: title, ...(size ? { size: Number(size) } : {}), multiple: multiple !== undefined }, children },
      ] });
    }

    /** Checkbox groups and multiple selects share the same domain, defaults and validation. */
    function arrayChoice(node: ContainerDirective): void {
      const list = node.name === 'select';
      const kind = list ? 'multiple select' : 'checkbox';
      const attrs = node.attributes ?? {};
      const name = controlName(node);
      const fail = (message: string) => { showError(node, message); node.children = []; };
      if (!list && Object.keys(attrs).some(key => key !== 'input' && key !== 'options' && !actionKeys.includes(key))) return fail('checkbox accepts only input=, options=, apply=, require= and message=; defaults belong in calc');
      const def = program.arrayInputs?.find(input => input.name === name);
      if (!def && brokenNote(node, name)) return;
      if (!def) return fail(inputNames.has(name) ? `"${name}" is a number input; a ${list ? kind : 'checkbox group'} needs an array input, such as input ${name} = []`
        : textInputs.has(name) ? `"${name}" is a string input; a ${list ? kind : 'checkbox group'} needs an array input, so use :::radio or :::select for one string`
        : `${kind} input= must name a calc array input, such as input extras = []`);
      const label = node.children[0];
      const hasLabel = label?.type === 'paragraph' && label.data?.directiveLabel;
      const title = hasLabel ? controlLabel(label).trim() : '';
      if (!title) return fail(`${kind} needs a nonempty bracket label`);
      const domain = new Set<ChoiceValue>();
      const strings = def.type === 'strings';
      if (!strings && def.type && def.type !== 'array') return fail(`${kind} requires an array of numbers or strings`);
      const defaults = def.default as readonly ChoiceValue[];
      const selected = new Set(defaults);
      const element = def.constraint?.kind === 'array' ? def.constraint.element : undefined;
      const memberRange = element?.kind === 'number' ? element.range : def.range;
      // `in ["A", "B"]` and `in array[..3] of ["A", "B"]` (#578) list the members a reader can choose alike.
      const listed = element?.kind === 'number' || element?.kind === 'string' ? element.values : undefined;
      const members = def.choices ?? def.domain ?? (listed && [...listed]);
      const children: ElementContent[] = [];
      const options = choiceOptions(node, kind, strings, listed ? undefined : element, members);
      if (!options) return;
      if (typeof options === 'string') return fail(options);
      for (const { value, label } of options) {
        if (domain.has(value)) return fail(`${kind} option values must be unique`);
        if (typeof value === 'number' && !members && memberRange && (value < memberRange.min || value > memberRange.max)) return fail(`${kind} option is outside the calc input range`);
        domain.add(value);
        const text = { type: 'text' as const, value: label };
        if (list) {
          children.push({ type: 'element', tagName: 'option', properties: { value: String(value), selected: selected.has(value) }, children: [text] });
          continue;
        }
        children.push({ type: 'element', tagName: 'label', properties: {}, children: [
          { type: 'element', tagName: 'input', properties: { type: 'checkbox', value: String(value), checked: selected.has(value) }, children: [] },
          text,
        ] });
      }
      const missing = defaults.find(value => !domain.has(value));
      if (missing !== undefined) return fail(`${kind} options must include every member of the calc default; ${showChoice(missing)} is missing`);
      const outside = checkDomain(node, kind, name, members, domain);
      if (outside) return fail(outside);
      const previous = choiceDomains.get(name);
      if (previous && (previous.size !== domain.size || [...domain].some(value => !previous.has(value)))) return fail(`${kind} groups sharing an input must have the same option values`);
      choiceDomains.set(name, domain);
      node.children = [];
      if (list) return renderSelect(node, name, title, children);
      node.data = { hName: 'fieldset', hProperties: { className: ['active-input-checkbox'], dataActiveInput: name, ...applyProps(node) }, hChildren: [
        { type: 'element', tagName: 'legend', properties: {}, children: [{ type: 'text', value: title }] },
        ...children,
      ] };
    }

    /**
     * :::pie[Title]{labels=… share=… format=…} with ::slice[Label]{value=expr} children (#143). Values are
     * weights, normalized to shares of the total. Renders a figure: a caption, an empty graphic box (the
     * SVG is added after sanitizing, from numbers only) and a legend list that is also the text alternative.
     */
    function pie(node: ContainerDirective): void {
      const attrs = node.attributes ?? {};
      const fail = (message: string) => { showError(node, message); node.children = []; };
      if (Object.keys(attrs).some(key => !['labels', 'share', 'digits', 'format'].includes(key))) return fail('pie accepts only labels, share (or digits), and format');
      const labels = (attrs.labels ?? 'percent') as PieLabels;
      if (!PIE_LABELS.includes(labels)) return fail(`unknown labels "${attrs.labels ?? ''}" (use percent, value, both or none)`);
      // The percentages: share=percent:N (#151), or the older digits=N, which means the same.
      let share: Format = { kind: 'percent', digits: 0 };
      if (attrs.share !== undefined && attrs.digits !== undefined) return fail('use share=percent:N or digits=N, not both');
      if (attrs.share !== undefined || attrs.digits !== undefined) {
        const what = attrs.share !== undefined ? 'share' : 'digits';
        if (labels !== 'percent' && labels !== 'both') return fail(`${what} sets how percentages are shown; it needs labels=percent or labels=both`);
      }
      if (attrs.share !== undefined) {
        const parsed = parseFormat(attrs.share ?? undefined);
        if (typeof parsed === 'string') return fail(parsed);
        if (parsed.kind !== 'percent') return fail('share is a fraction of the total: use share=percent or share=percent:N');
        share = parsed;
      }
      if (attrs.digits !== undefined) {
        if (!/^\d{1,2}$/.test(attrs.digits ?? '') || Number(attrs.digits) > 15) return fail('digits must be a whole number from 0 to 15');
        share = { kind: 'percent', digits: Number(attrs.digits) };
      }
      let format: Format = { kind: 'auto' };
      if (attrs.format !== undefined) {
        if (labels !== 'value' && labels !== 'both') return fail('format sets how values are shown; it needs labels=value or labels=both');
        const parsed = parseFormat(attrs.format ?? undefined);
        if (typeof parsed === 'string') return fail(parsed);
        format = parsed;
      }
      const shown = isVisible(node);
      const heading = chartTitle(node, shown);
      const title = heading.text;
      if (!heading.content.length) return fail('pie needs a nonempty bracket title, e.g. :::pie[Portfolio]');
      const slices = node.children.slice(1);
      if (!slices.length || slices.length > MAX_SLICES) return fail(`pie needs 1 to ${MAX_SLICES} slices`);
      const items: { label: string; content: ElementContent[]; expression: string; result: NumberResult; color: number; show?: string; showCompiled?: ReturnType<typeof session.compile>; node: LeafDirective }[] = [];
      for (const slice of slices) {
        if (slice.type !== 'leafDirective' || slice.name !== 'slice') return fail('pie children must be ::slice[label]{value=expression}');
        const raw = slice.attributes?.value;
        if (!raw?.trim() || Object.keys(slice.attributes ?? {}).some(key => !['value', 'color', 'show'].includes(key))) return fail('each slice needs value= with a calc expression, and optionally color= and show=');
        const rawColor = slice.attributes?.color;
        const explicit = rawColor === undefined || rawColor === null ? undefined : parseSliceColor(rawColor);
        if (typeof explicit === 'string') return fail(explicit);
        const sliceLabel = chartLabel(slice, shown);
        const name = sliceLabel.name;
        if (!sliceLabel.content.length) return fail('each slice needs a nonempty bracket label');
        const compiled = session.compile(raw.trim(), 'value', undefined, SHOWS_MISSING);
        const diagnostic = compiled.diagnostics[0];
        if (diagnostic && shown) return fail(`slice "${name}": ${diagnostic.message}`);
        // show= (#364): a falsy value leaves the slice out of the pie, the legend and the text.
        const rawShow = slice.attributes?.show;
        const checked = rawShow === undefined ? undefined : liveAttribute(rawShow, `slice "${name}" show`);
        if (typeof checked === 'string' && (shown || !rawShow?.trim())) return fail(checked);
        // Hidden `when`: keep an invalid expression for the runtime to report when revealed (#366 review).
        const show = typeof checked === 'string' ? session.compile(rawShow!.trim(), 'value') : checked;
        items.push({ label: name, content: sliceLabel.content, expression: raw.trim(), result: shown ? compiled.evaluate() : { kind: 'value', value: 0 }, color: sliceColor(items.length, explicit), ...(show && typeof show !== 'string' ? { show: rawShow!.trim(), showCompiled: show } : {}), node: slice });
      }
      const shows = items.map(item => {
        const r = shown ? item.showCompiled?.evaluate() : undefined;
        if (r?.kind !== 'error') return { hidden: !shownBy(r) };
        report({ message: `slice "${item.label}": show: ${r.message}`, severity: 'error' }, at(item.node));
        return { hidden: false, problem: `show: ${r.message}` };
      });
      const visible = shows.map(s => !s.hidden);
      const state = shown ? pieState(items.map(item => item.result), visible) : { kind: 'empty' as const };
      const text = shown ? pieTexts(state, items.length, labels, share, format, options.locale, visible) : { texts: items.map(() => ''), status: '' };
      if (state.kind === 'error') report({ message: `slice "${items[state.index]!.label}": ${state.message}`, severity: 'error' }, at(slices[state.index]!));
      node.children = [];
      const legend: ElementContent[] = items.map((item, i) => {
        const failed = state.kind === 'error' && state.index === i;
        const problem = !failed && shows[i]!.problem;
        return {
          type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], dataActiveSlice: item.expression, ...(item.show !== undefined ? { dataActiveShow: item.show } : {}), ...(shows[i]!.hidden ? { hidden: true } : {}) }, children: [
            { type: 'element', tagName: 'span', properties: { className: ['active-chart-swatch', `active-chart-c${item.color}`] }, children: [] },
            { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: item.content },
            { type: 'element', tagName: 'span', properties: { className: ['active-chart-share', ...(failed || problem ? ['active-error'] : [])] }, children: [{ type: 'text', value: problem ? `⚠ ${problem}` : text.texts[i]! }] },
          ],
        };
      });
      node.data = {
        hName: 'figure',
        hProperties: {
          className: ['active-chart', 'active-pie'], dataActiveChart: 'pie', dataActivePieLabels: labels,
          ...(attrs.share !== undefined || attrs.digits !== undefined ? { dataActivePieShare: `percent:${(share as { digits: number }).digits}` } : {}),
          ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
          // Shares for the server-rendered SVG (added after sanitizing); the runtime recomputes them.
          ...(state.kind === 'ok' ? { dataActivePieShares: state.shares.join(',') } : {}),
          dataActivePieColors: items.map(item => item.color).join(','),
        },
        hChildren: [
          caption(heading),
          // A named image; its data is in the legend list beside it, which stays outside the image.
          { type: 'element', tagName: 'div', properties: { className: ['active-pie-graphic'], role: 'img', ariaLabel: `Pie chart: ${title}` }, children: [] },
          { type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend'] }, children: legend },
          { type: 'element', tagName: 'p', properties: { className: ['active-chart-status'], hidden: !text.status }, children: [{ type: 'text', value: text.status }] },
        ],
      };
    }

    /**
     * :::bars[Title]{labels=… format=… max=… direction=… stack=…} (#160, #364). A plain bar is
     * ::bar[Label]{value=expr color=N show=expr}; a stacked bar is a ::bar[Label]{show=expr} line followed by its
     * ::segment[Label]{value=expr color=N show=expr} lines, up to the next ::bar. One list row per bar (label, bar,
     * value): the list is the text alternative, and each row's SVG is added after sanitizing, from numbers only.
     */
    function bars(node: ContainerDirective): void {
      const attrs = node.attributes ?? {};
      const fail = (message: string) => { showError(node, message); node.children = []; };
      // A problem in one child line is reported at that line; the chart shows it in place of the bars.
      const failAt = (child: { position?: Root['position'] }, message: string) => {
        if (isVisible(node)) report({ message, severity: 'error' }, at(child));
        node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
        node.children = [];
      };
      // Generated rows (#365): one ::bar line (and its segments) is the template of every row.
      if (Object.keys(attrs).some(key => GENERATOR_KEYS.includes(key))) return generatedBarsChart(node);
      const segmented = node.children.some(child => child.type === 'leafDirective' && child.name === 'segment');
      if (Object.keys(attrs).some(key => !['labels', 'format', 'max', 'direction', 'stack'].includes(key))) return fail('bars accepts only labels, format, max, direction and stack');
      const direction = (attrs.direction ?? 'right') as BarDirection;
      if (!BAR_DIRECTIONS.includes(direction)) return fail(`unknown direction "${attrs.direction ?? ''}" (use right or up)`);
      if (attrs.stack !== undefined && !segmented) return fail('stack needs stacked bars: ::segment lines after each ::bar');
      const stack = (attrs.stack ?? 'sum') as BarStack;
      if (!BAR_STACKS.includes(stack)) return fail(`unknown stack "${attrs.stack ?? ''}" (use sum or percent)`);
      const labels = (attrs.labels ?? (segmented ? 'total' : 'value')) as BarLabels | StackLabels;
      if (segmented ? !STACK_LABELS.includes(labels as StackLabels) : !BAR_LABELS.includes(labels as BarLabels)) {
        if (labels === 'total') return fail('labels=total needs stacked bars (::segment lines); a plain bar shows its value with labels=value');
        return fail(`unknown labels "${attrs.labels ?? ''}" (use ${segmented ? 'total, value or none' : 'value or none'})`);
      }
      let format: Format = { kind: 'auto' };
      if (attrs.format !== undefined) {
        const parsed = parseFormat(attrs.format ?? undefined);
        if (typeof parsed === 'string') return fail(parsed);
        format = parsed;
      }
      let max: number | undefined;
      if (attrs.max !== undefined) {
        if (segmented && stack === 'percent') return fail('max has no effect with stack=percent: every bar fills the scale');
        const parsed = constantControlValue((attrs.max ?? '').trim(), 'max');
        if (typeof parsed === 'string') return fail(parsed);
        if (!(parsed > 0)) return fail('max must be greater than 0');
        max = parsed;
      }
      const shown = isVisible(node);
      const heading = chartTitle(node, shown);
      const title = heading.text;
      if (!heading.content.length) return fail('bars needs a nonempty bracket title, e.g. :::bars[Monthly costs]');
      // A stacked bar's segments are the ::segment lines after its ::bar, up to the next ::bar.
      const groups: { bar: LeafDirective; segments: LeafDirective[] }[] = [];
      for (const row of node.children.slice(1)) {
        if (row.type === 'leafDirective' && row.name === 'segment') {
          const last = groups.at(-1);
          if (!last) return failAt(row, 'a ::segment belongs to the ::bar line above it; start the chart with ::bar[Label]');
          last.segments.push(row);
          continue;
        }
        if (row.type === 'containerDirective' && row.name === 'bar') return failAt(row, 'write a stacked bar as a ::bar[Label] line followed by its ::segment lines, not as a :::bar container');
        if (row.type !== 'leafDirective' || row.name !== 'bar') return fail('bars children must be ::bar[label]{value=expression}');
        groups.push({ bar: row, segments: [] });
      }
      if (!groups.length || groups.length > MAX_BARS) return fail(`bars needs 1 to ${MAX_BARS} bars`);
      /** A show= attribute (#364): compiled, undefined without one, or a message. */
      const showOf = (raw: string | null | undefined, what: string) => {
        if (raw === undefined) return undefined;
        const compiled = liveAttribute(raw, `${what} show`);
        // Inside a hidden `when` the error isn't reported yet, but the expression is kept, so the runtime
        // reports it (and keeps the item shown) once the branch is revealed (#366 review).
        return typeof compiled === 'string' && !shown && raw?.trim() ? session.compile(raw.trim(), 'value') : compiled;
      };
      /** Evaluates a show= attribute: falsy hides; an error keeps the item shown and is reported at its line. */
      const evaluateShow = (compiled: ReturnType<typeof session.compile> | undefined, what: string, at_: { position?: Root['position'] }): { hidden: boolean; problem?: string } => {
        if (!shown || !compiled) return { hidden: false };
        const r = compiled.evaluate();
        if (r.kind !== 'error') return { hidden: !shownBy(r) };
        report({ message: `${what}: show: ${r.message}`, severity: 'error' }, at(at_));
        return { hidden: false, problem: `show: ${r.message}` };
      };
      /** Bars and segments count toward one budget per document; charged only for a chart that renders. */
      const charge = (cost: number): boolean => {
        if (barItems + cost <= MAX_BAR_ITEMS) { barItems += cost; return true; }
        const message = `document exceeds ${MAX_BAR_ITEMS} bars and segments in total`;
        if (!shown) report({ message, severity: 'error' }, at(node));
        fail(message);
        return false;
      };
      const figure = (extra: Record<string, string | string[]>, children: ElementContent[]) => {
        node.children = [];
        node.data = {
          hName: 'figure',
          hProperties: {
            className: ['active-chart', 'active-bars', ...(segmented ? ['active-bars-stacked'] : []), ...(direction === 'up' ? ['active-bars-up'] : [])], dataActiveChart: 'bars',
            ...(attrs.labels !== undefined ? { dataActiveBarLabels: labels } : {}),
            ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
            ...(max !== undefined ? { dataActiveBarMax: String(max) } : {}),
            ...(direction === 'up' ? { dataActiveBarDirection: 'up' } : {}),
            ...extra,
          },
          hChildren: [
            caption(heading),
            // role=list: WebKit drops list semantics (and with them this name) from lists styled without bullets.
            ...children,
          ],
        };
      };
      const listOf = (rows: ElementContent[], empty = false): ElementContent => ({ type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend', 'active-bars-list'], role: 'list', ariaLabel: `Bar chart: ${title}`, ...(empty ? { hidden: true } : {}) }, children: rows });
      /** With show= every bar can be hidden (#372): the list is hidden then, and this status says so. Without show= there is none. */
      const statusOf = (withShow: boolean, empty: boolean): ElementContent[] => withShow
        ? [{ type: 'element', tagName: 'p', properties: { className: ['active-chart-status'], hidden: !empty }, children: [{ type: 'text', value: empty ? NOTHING_SHOWN : '' }] }]
        : [];

      if (!segmented) {
        const items: { label: string; content: ElementContent[]; expression: string; compiled: CompiledMissingExpression; color: number; show?: string; showCompiled?: ReturnType<typeof session.compile>; node: LeafDirective }[] = [];
        for (const { bar: row } of groups) {
          const raw = row.attributes?.value;
          if (!raw?.trim() || Object.keys(row.attributes ?? {}).some(key => !['value', 'color', 'show'].includes(key))) return fail('each bar needs value= with a calc expression, and optionally color= and show=');
          const rawColor = row.attributes?.color;
          const explicit = rawColor === undefined || rawColor === null ? undefined : parseSliceColor(rawColor, 'bar');
          if (typeof explicit === 'string') return fail(explicit);
          const barLabel = chartLabel(row, shown);
          const name = barLabel.name;
          if (!barLabel.content.length) return fail('each bar needs a nonempty bracket label');
          const compiled = session.compile(raw.trim(), 'value', undefined, SHOWS_MISSING);
          const diagnostic = compiled.diagnostics[0];
          if (diagnostic && shown) return fail(`bar "${name}": ${diagnostic.message}`);
          const show = showOf(row.attributes?.show, `bar "${name}"`);
          if (typeof show === 'string') return failAt(row, show);
          items.push({ label: name, content: barLabel.content, expression: raw.trim(), compiled, color: explicit ?? 1, ...(show ? { show: (row.attributes!.show ?? '').trim(), showCompiled: show } : {}), node: row });
        }
        if (!charge(items.length)) return;
        const shows = items.map(item => evaluateShow(item.showCompiled, `bar "${item.label}"`, item.node));
        const visible = shows.map(s => !s.hidden);
        const state = shown ? barState(items.map(item => item.compiled.evaluate()), visible) : undefined;
        const texts = state ? barTexts(state, items.length, format, options.locale, visible) : items.map(() => '');
        if (state?.kind === 'error') report({ message: `bar "${items[state.index]!.label}": ${state.message}`, severity: 'error' }, at(items[state.index]!.node));
        const list: ElementContent[] = items.map((item, i) => {
          const failed = state?.kind === 'error' && state.index === i;
          const problem = !failed && shows[i]!.problem;
          return {
            type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], dataActiveBar: item.expression, dataActiveBarColor: String(item.color), ...(item.show !== undefined ? { dataActiveShow: item.show } : {}), ...(shows[i]!.hidden ? { hidden: true } : {}) }, children: [
              { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: item.content },
              // The row's bar; its SVG is added after sanitizing (server) or drawn by the runtime.
              { type: 'element', tagName: 'span', properties: { className: ['active-bar-track'] }, children: [] },
              // With labels=none the value stays in the row for screen readers, visually hidden; an error stays visible.
              { type: 'element', tagName: 'span', properties: { className: ['active-chart-share', ...(failed || problem ? ['active-error'] : barTextHidden(labels, false, texts[i]!) ? ['active-visually-hidden'] : [])] }, children: [{ type: 'text', value: problem ? `⚠ ${problem}` : texts[i]! }] },
            ],
          };
        });
        // Values for the server-rendered bars (added after sanitizing); the runtime recomputes them.
        const empty = !visible.some(Boolean);
        return figure(state?.kind === 'ok' ? { dataActiveBarValues: state.values.join(',') } : {}, [listOf(list, empty), ...statusOf(items.some(item => item.show !== undefined), empty)]);
      }

      // Stacked bars: every bar has the same segments in the same order, so the chart has one legend.
      type Compiled = ReturnType<typeof session.compile>;
      const names: string[] = [];
      /** Segment names for messages, and the label source of bar 0's segments, which later bars are compared with (#392). */
      const segNames: string[] = [];
      const sources: string[] = [];
      const keys: string[] = [];
      const nameContent: ElementContent[][] = [];
      const colors: (number | undefined)[] = [];
      const colorFrom: string[] = [];
      const items: { label: string; content: ElementContent[]; show?: string; showCompiled?: Compiled; node: LeafDirective; segments: { expression: string; compiled: CompiledMissingExpression; show?: string; showCompiled?: Compiled; node: LeafDirective }[] }[] = [];
      for (const [b, { bar, segments }] of groups.entries()) {
        const barLabel = chartLabel(bar, shown);
        const name = barLabel.name;
        if (!barLabel.content.length) return failAt(bar, 'each bar needs a nonempty bracket label');
        if (!segments.length) return failAt(bar, `bar "${name}" has no ::segment lines; in a stacked chart every bar needs them`);
        if (bar.attributes?.value !== undefined) return failAt(bar, `bar "${name}" has value= and ::segment lines; give one or the other`);
        if (Object.keys(bar.attributes ?? {}).some(key => key !== 'show')) return failAt(bar, `bar "${name}" has segments, so it takes only show=; values and colors go on its ::segment lines`);
        if (segments.length > MAX_SEGMENTS) return failAt(segments[MAX_SEGMENTS]!, `bar "${name}" has ${segments.length} segments; a bar has at most ${MAX_SEGMENTS}`);
        const show = showOf(bar.attributes?.show, `bar "${name}"`);
        if (typeof show === 'string') return failAt(bar, show);
        const item: (typeof items)[number] = { label: name, content: barLabel.content, ...(show ? { show: (bar.attributes!.show ?? '').trim(), showCompiled: show } : {}), node: bar, segments: [] };
        for (const [s, seg] of segments.entries()) {
          const raw = seg.attributes?.value;
          if (!raw?.trim() || Object.keys(seg.attributes ?? {}).some(key => !['value', 'color', 'show'].includes(key))) return failAt(seg, 'each segment needs value= with a calc expression, and optionally color= and show=');
          // Only bar 0's segment labels are rendered (the legend). A later bar's label with the same source is the
          // same label, so it isn't evaluated, charged to the label budget or reported again (#392).
          const source = labelSource(seg, file).trim();
          const same = b > 0 && s < sources.length && sources[s] === source;
          // Each bar's text names its segments, so a string in the name is repeated once per bar.
          const segment = same ? undefined : chartLabel(seg, shown, b === 0 ? 1 + groups.length : 1);
          const segLabel = segment ? segment.name : segNames[s]!;
          if (segment && !segment.content.length) return failAt(seg, 'each segment needs a nonempty bracket label');
          if (b === 0) {
            if (keys.includes(segment!.key)) return failAt(seg, `segment "${segLabel}" appears twice in bar "${name}"; the segments of a bar need different labels`);
            names.push(segment!.text);
            segNames.push(segLabel);
            sources.push(source);
            keys.push(segment!.key);
            nameContent.push(segment!.content);
          } else if ((segment && keys[s] !== segment.key) || segments.length !== names.length) {
            return failAt(!segment || keys[s] === segment.key ? bar : seg, `bar "${name}" must have the same segments as bar "${items[0]!.label}", in the same order (${segNames.join(', ')}), so the chart has one legend`);
          }
          const rawColor = seg.attributes?.color;
          const explicit = rawColor === undefined || rawColor === null ? undefined : parseSliceColor(rawColor, 'segment');
          if (typeof explicit === 'string') return failAt(seg, explicit);
          if (explicit !== undefined) {
            if (colors[s] !== undefined && colors[s] !== explicit) return failAt(seg, `segment "${segLabel}" has color ${explicit} here but color ${colors[s]} in bar "${colorFrom[s]}"; a segment keeps one color, for one legend`);
            colors[s] = explicit;
            colorFrom[s] = name;
          }
          const compiled = session.compile(raw.trim(), 'value', undefined, SHOWS_MISSING);
          const diagnostic = compiled.diagnostics[0];
          if (diagnostic && shown) return failAt(seg, `bar "${name}", segment "${segLabel}": ${diagnostic.message}`);
          const segShow = showOf(seg.attributes?.show, `bar "${name}", segment "${segLabel}"`);
          if (typeof segShow === 'string') return failAt(seg, segShow);
          item.segments.push({ expression: raw.trim(), compiled, ...(segShow ? { show: (seg.attributes!.show ?? '').trim(), showCompiled: segShow } : {}), node: seg });
        }
        items.push(item);
      }
      if (!charge(items.length * names.length)) return;
      const segColors = names.map((_, s) => sliceColor(s, colors[s]));
      const barShows = items.map(item => evaluateShow(item.showCompiled, `bar "${item.label}"`, item.node));
      const segShows = items.map(item => item.segments.map((seg, s) => evaluateShow(seg.showCompiled, `bar "${item.label}", segment "${segNames[s]}"`, seg.node)));
      const visible = items.map((_, b) => segShows[b]!.map(s => !barShows[b]!.hidden && !s.hidden));
      const state = shown ? stackState(items.map(item => item.segments.map(seg => seg.compiled.evaluate())), visible, stack) : undefined;
      const texts = state ? stackTexts(state, visible, names, stack, format, options.locale) : { totals: items.map(() => ''), parts: items.map(() => names.map(() => '')) };
      if (state?.kind === 'error') report({ message: `bar "${items[state.bar]!.label}", segment "${segNames[state.segment]}": ${state.message}`, severity: 'error' }, at(items[state.bar]!.segments[state.segment]!.node));
      const span = (className: string[], value: string, extra: Record<string, unknown> = {}): ElementContent => ({ type: 'element', tagName: 'span', properties: { className, ...extra }, children: [{ type: 'text', value }] });
      // A bar with every segment hidden is hidden as a whole (#372), unless its own show= failed: the error
      // keeps it shown with its ⚠ note, like every other show= error (#374 review).
      const rowShown = visible.map((row, b) => row.some(Boolean) || !!barShows[b]!.problem);
      const list: ElementContent[] = items.map((item, b) => {
        const failed = state?.kind === 'error' && state.bar === b;
        // A show= that failed keeps its item shown; the bar's text says so.
        const segProblem = segShows[b]!.findIndex(s => s.problem);
        const problem = failed ? undefined : barShows[b]!.problem ?? (segProblem >= 0 ? `${names[segProblem]}: ${segShows[b]![segProblem]!.problem}` : undefined);
        return {
          type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], ...(item.show !== undefined ? { dataActiveShow: item.show } : {}), ...(rowShown[b] ? {} : { hidden: true }) }, children: [
            { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: [...item.content, span(['active-visually-hidden'], ': ')] },
            { type: 'element', tagName: 'span', properties: { className: ['active-bar-track'] }, children: [] },
            // The bar's text alternative, one part per segment; shown with labels=value, otherwise for screen readers only.
            { type: 'element', tagName: 'span', properties: { className: ['active-bar-parts', ...(labels === 'value' ? [] : ['active-visually-hidden'])] }, children: item.segments.map((seg, s) => span(['active-bar-part'], texts.parts[b]![s]!, {
              dataActiveSegment: seg.expression, dataActiveColor: String(segColors[s]), ...(seg.show !== undefined ? { dataActiveShow: seg.show } : {}), ...(segShows[b]![s]!.hidden ? { hidden: true } : {}),
            })) },
            // A total too large for a number has no text, and then no "; total" before it (#372).
            span(['active-visually-hidden'], '; total ', state?.kind === 'ok' && rowShown[b] && !problem && !texts.totals[b] ? { hidden: true } : {}),
            span(['active-chart-share', ...(failed || problem ? ['active-error'] : barTextHidden(labels, true, texts.totals[b]!) ? ['active-visually-hidden'] : [])], problem ? `⚠ ${problem}` : texts.totals[b]!),
          ],
        };
      });
      // The legend: one swatch per segment, absent while that segment is hidden in every bar. Each bar's text names its
      // segments, so the legend is only for sight.
      const key: ElementContent = { type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend', 'active-bars-key'], ariaHidden: 'true' }, children: names.map((name, s): ElementContent => ({
        type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], dataActiveColor: String(segColors[s]), ...(visible.some(row => row[s]) || !shown ? {} : { hidden: true }) }, children: [
          { type: 'element', tagName: 'span', properties: { className: ['active-chart-swatch', `active-chart-c${segColors[s]}`] }, children: [] },
          { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: nameContent[s]! },
        ],
      })) };
      const empty = !rowShown.some(Boolean);
      const withShow = items.some(item => item.show !== undefined || item.segments.some(seg => seg.show !== undefined));
      figure({ dataActiveBarStack: stack, ...(state?.kind === 'ok' ? { dataActiveBarValues: state.values.map(row => row.join(',')).join(';') } : {}) }, [listOf(list, empty), key, ...statusOf(withShow, empty)]);
    }

    /** A neutral element from the shared generator code, as hast. */
    function toHast(piece: Piece | string): ElementContent {
      if (typeof piece === 'string') return { type: 'text', value: piece };
      return { type: 'element', tagName: piece.tag, properties: { ...(piece.props ?? {}) }, children: (piece.children ?? []).map(toHast) };
    }

    /**
     * The generator attributes (#365) of a :::table, :::bars or :::line: from= and next= (live), or rows= (live,
     * an array, #517; tables and charts alike) after an optional from=, until= (live, optional), limit= (a constant
     * whole number from 1 to MAX_ROWS) and every= (a constant from 1 to limit, default 1). A string is the problem.
     */
    function generatorOf(attrs: Record<string, string | null | undefined>, what: string): Generator | string {
      const from = attrs.from?.trim(), next = attrs.next?.trim(), rows = attrs.rows?.trim();
      if (attrs.rows !== undefined) {
        if (!rows) return 'rows needs a calc expression that gives an array of rows, e.g. rows=years';
        if (attrs.next !== undefined) return `a generated ${what} takes next= or rows=, not both: rows= already lists the rows after from=`;
        if (attrs.from !== undefined && !from) return 'from needs a calc expression, the row before the rows, e.g. from=start';
      } else if (!from || !next) return `a generated ${what} needs from= (the first row) and next= (the row after row), e.g. from=start next="step(row)", or rows= (an array of rows, e.g. rows=years)`;
      if (attrs.until !== undefined && !attrs.until?.trim()) return 'until needs a calc expression over row, e.g. until="row.year >= years"';
      if (attrs.limit === undefined) return `a generated ${what} needs limit=, the most rows it may make (a whole number from 1 to ${MAX_ROWS})`;
      const limit = constantControlValue((attrs.limit ?? '').trim(), 'limit');
      if (typeof limit === 'string') return limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ROWS) return `limit must be a whole number from 1 to ${MAX_ROWS}`;
      let every = 1;
      if (attrs.every !== undefined) {
        const parsed = constantControlValue((attrs.every ?? '').trim(), 'every');
        if (typeof parsed === 'string') return parsed;
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > limit) return 'every must be a whole number from 1 to limit';
        every = parsed;
      }
      const source: RowsSource = rows !== undefined ? { ...(from ? { from } : {}), rows } : { from: from!, next: next! };
      return { ...source, ...(attrs.until !== undefined ? { until: attrs.until!.trim() } : {}), limit, every };
    }

    /** The calc spec of a generator with these cells. */
    function rowsSpec(g: Generator, cells: readonly string[]): RowsSpec {
      return { ...rowsSource(g), ...(g.until !== undefined ? { until: g.until } : {}), cells };
    }

    /** The row attributes the runtime reads, as hast properties. */
    function rowProperties(g: Generator): Record<string, string> {
      return {
        ...(g.from !== undefined ? { dataActiveRowFrom: g.from } : {}), ...(g.next !== undefined ? { dataActiveRowNext: g.next } : {}), ...(g.rows !== undefined ? { dataActiveRowRows: g.rows } : {}),
        ...(g.until !== undefined ? { dataActiveRowUntil: g.until } : {}), dataActiveRowLimit: String(g.limit), ...(g.every !== 1 ? { dataActiveRowEvery: String(g.every) } : {}),
      };
    }

    /** A generator problem in from, next or until, as text for the control. */
    function chainProblem(rows: CompiledRows<ScalarResult>): string | undefined {
      const p = rows.problems.find(problem => typeof problem.part === 'string');
      return p && `${p.part}: ${p.diagnostic.message}`;
    }

    /** A document name `row` is hidden inside a generator, where row is the current row: say so once per control. */
    function warnRowShadow(node: ContainerDirective, what: string): void {
      if (program.names.has(ROW) && isVisible(node)) report({ message: `the document defines "${ROW}", but inside this ${what}'s next, until and values ${ROW} is the current row (from still reads the document's ${ROW}); rename the document's ${ROW} to use it there`, severity: 'warning' }, at(node));
    }

    /** Reports a generated control's stop reason at render: an error in from/next/until, or until not reached within limit (a warning). */
    function reportRows(node: ContainerDirective, label: string, result: RowsResult<ScalarResult>, limit: number, hasUntil: boolean): void {
      const end = result.end;
      if (end.kind === 'error') report({ message: `${label}: ${end.part}${end.part === 'from' ? '' : ` (row ${end.row + 1})`}: ${end.message}`, severity: 'error' }, at(node));
      else if (end.kind === 'max' && hasUntil) report({ message: `${label}: until was not reached within limit=${limit} rows; the rows stop there`, severity: 'warning' }, at(node));
    }

    /**
     * What the length analysis (CALC-NESTED "Lengths") proves about a rows= generator, as render warnings: rows= is
     * always empty, or, without until=, it can have more rows than limit= shows (the rest are cut with no note).
     */
    function reportRowsLength(node: ContainerDirective, label: string, rows: CompiledRows<ScalarResult>, g: Generator): void {
      if (g.rows === undefined || !isVisible(node)) return;
      const length = rows.rowsLength();
      if (!length) return;
      const prefix = g.from !== undefined ? 1 : 0;
      if (length.max === 0) {
        report({ message: `${label}: rows is always an empty array, so ${prefix ? 'only the from row is shown' : 'nothing is shown'}`, severity: 'warning' }, at(node));
        return;
      }
      const most = length.max + prefix;
      if (g.until !== undefined || most <= g.limit) return;
      const fix = most <= MAX_ROWS ? `raise limit to ${most}, or add until=` : `limit can be at most ${MAX_ROWS}: shorten rows, or add until=`;
      report({ message: `${label}: rows can have up to ${length.max} elements${prefix ? ' after from' : ''}, more than limit=${g.limit} shows; the rows past the limit are cut without a note (${fix})`, severity: 'warning' }, at(node));
    }

    /**
     * :::table[Title]{from next until? limit every? format? caption=hidden?} with
     * ::col[Header]{value=expr format=fmt? prefix=text? suffix=text? good=expr? bad=expr?} children (#365): a real table, one row per
     * generated row (every Nth with every=, always the last). The row count is live; the columns and the limit are
     * constant. Each cell reads `row`. prefix and suffix are literal texts around a numeric cell, and caption=hidden
     * keeps the title for assistive technology only (#607). good and bad are conditions over row, as on :value (#605).
     */
    function table(node: ContainerDirective): void {
      const attrs = node.attributes ?? {};
      const shown = isVisible(node);
      const fail = (message: string, where: { position?: Root['position'] } = node) => {
        if (shown) report({ message, severity: 'error' }, at(where));
        node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
        node.children = [];
      };
      if (Object.keys(attrs).some(key => ![...GENERATOR_KEYS, 'format', 'sortBy', 'order', 'caption'].includes(key))) return fail('table accepts only from, next, rows, until, limit, every, format, sortBy, order and caption');
      if (attrs.caption !== undefined && attrs.caption !== 'hidden') return fail(`unknown caption "${attrs.caption ?? ''}" (use caption=hidden to keep the title for screen readers only, or leave caption out to show it)`);
      const sortBy = attrs.sortBy?.trim();
      if (attrs.sortBy !== undefined && !sortBy) return fail('table sortBy needs a numeric key expression');
      if (attrs.order !== undefined && !sortBy) return fail('table order needs sortBy');
      const order = attrs.order === undefined ? 'asc' : attrs.order;
      if (order !== 'asc' && order !== 'desc') return fail('table order must be asc or desc');
      const gen = generatorOf(attrs, 'table');
      if (typeof gen === 'string') return fail(gen);
      const tableFormat = formatAttribute(attrs.format);
      if (typeof tableFormat === 'string') return fail(tableFormat);
      const title = titleOf(node);
      if (!title) return fail('table needs a nonempty bracket title, e.g. :::table[Year by year]');
      const cols = node.children.slice(1);
      const columns: { header: string; expression: string; format: Format; spec?: string; units?: CellUnits; tone?: CellTone; node: LeafDirective }[] = [];
      for (const col of cols) {
        if (col.type !== 'leafDirective' || col.name !== 'col') return fail('table children must be ::col[Header]{value=expression}', col);
        const a = col.attributes ?? {};
        if (Object.keys(a).some(key => !['value', 'format', 'prefix', 'suffix', 'good', 'bad'].includes(key)) || !a.value?.trim()) return fail('each column needs value= with a calc expression over row, and optionally format=, prefix=, suffix=, good= and bad=', col);
        const header = controlLabel(col).trim();
        if (!header) return fail('each column needs a nonempty bracket header, e.g. ::col[Year]{value=row.year}', col);
        const format = a.format === undefined ? tableFormat : formatAttribute(a.format);
        if (typeof format === 'string') return fail(`column "${header}": ${format}`, col);
        // Literal text around each number, as on ::edit; bounded, since every row repeats it (#607).
        for (const name of ['prefix', 'suffix'] as const) {
          const text = unitText(a[name]);
          if (text !== undefined && !unitFits(text)) return fail(`column "${header}": ${name} can have at most ${MAX_UNIT_LENGTH} characters`, col);
        }
        const units = cellUnits(a.prefix, a.suffix);
        const tone: CellTone = {};
        for (const key of ['good', 'bad'] as const) {
          if (a[key] === undefined) continue;
          const condition = a[key]?.trim();
          if (!condition) return fail(`column "${header}": ${key} needs a calc expression over row`, col);
          tone[key] = condition;
        }
        columns.push({ header, expression: a.value.trim(), format, ...(a.format !== undefined ? { spec: a.format ?? '' } : {}), ...(units ? { units } : {}), ...(tone.good !== undefined || tone.bad !== undefined ? { tone } : {}), node: col });
      }
      if (!columns.length || columns.length > MAX_COLUMNS) return fail(`table needs 1 to ${MAX_COLUMNS} columns`);
      // Hidden cells give the tone conditions, and last the key, the same row binding, dependencies and budget as each column.
      const tones = columns.map(c => c.tone);
      const cells = [...columns.map(c => c.expression), ...toneCells(tones)];
      /** The tone condition a cell index is, in toneCells order; undefined for a column's value and the key. */
      const toneParts = columns.flatMap((c, column) => (['bad', 'good'] as const).flatMap(key => (c.tone?.[key] !== undefined ? [{ c, column, key }] : [])));
      const toneOf = (part: unknown) => (typeof part === 'number' ? toneParts[part - columns.length] : undefined);
      if (sortBy) cells.push(sortBy);
      // A column shows a missing number (#547); a tone condition and the sort key decide, so they refuse one.
      const rows = session.compileRows({ ...rowsSpec(gen, cells), displayColumns: columns.length, missing: columns.length });
      const chain = chainProblem(rows);
      if (chain) return fail(`table "${title}": ${chain}`);
      const cellProblem = rows.problems.find(p => typeof p.part === 'number' && !toneOf(p.part));
      if (cellProblem) {
        const c = columns[cellProblem.part as number];
        return fail(`table "${title}", ${c ? `column "${c.header}"` : 'sortBy'}: ${cellProblem.diagnostic.message}`, c?.node ?? node);
      }
      for (const index of rows.stringColumns ?? []) {
        const c = columns[index]!;
        const numeric = c.spec !== undefined ? 'format' : c.units?.prefix !== undefined ? 'prefix' : c.units?.suffix !== undefined ? 'suffix' : undefined;
        if (numeric) return fail(`table "${title}", column "${c.header}": ${numeric} requires a number`, c.node);
      }
      // Charged for a table that renders, by the most cells it can show; reported even in a hidden branch.
      const cost = rowCapacity(gen.limit, gen.every) * cells.length;
      if (tableCells + cost > MAX_TABLE_CELLS) {
        const message = `document exceeds ${MAX_TABLE_CELLS} generated table cells in total (this table can show ${cost})`;
        if (!shown) report({ message, severity: 'error' }, at(node));
        return fail(message);
      }
      tableCells += cost;
      warnRowShadow(node, 'table');
      const result = shown ? rows.evaluate(gen.limit, gen.every) : undefined;
      const built = result ? generatedTable(result, columns.map(c => c.format), options.locale, gen.limit, gen.until !== undefined, sortBy ? order : undefined, textOutput, undefined, columns.map(c => c.units), tones) : undefined;
      if (result) {
        reportRows(node, `table "${title}"`, result, gen.limit, gen.until !== undefined);
        reportRowsLength(node, `table "${title}"`, rows, gen);
        // A condition that doesn't compile leaves the column without a tone, as on :value; it is reported once, not at a row.
        const broken = new Set<string>();
        for (const p of rows.problems) {
          const tone = toneOf(p.part);
          if (!tone) continue;
          broken.add(`${tone.column} ${tone.key}`);
          report({ message: `table "${title}", column "${tone.c.header}" ${tone.key}: ${p.diagnostic.message}`, severity: 'error' }, at(tone.c.node));
        }
        for (const e of built!.errors) {
          if (e.tone && broken.has(`${e.column} ${e.tone}`)) continue;
          const c = columns[e.column];
          report({ message: `table "${title}", ${c ? `column "${c.header}"${e.tone ? ` ${e.tone}` : ''}` : 'sortBy'} (row ${e.row + 1}): ${e.message}`, severity: 'error' }, at(c?.node ?? node));
        }
      }
      node.children = [];
      node.data = {
        hName: 'div',
        hProperties: { className: ['active-table'], dataActiveChart: 'table', ...rowProperties(gen), ...(sortBy ? { dataActiveSortBy: sortBy, dataActiveOrder: order } : {}), ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}) },
        hChildren: [
          // The table scrolls sideways inside this box on narrow screens, never the page; keyboard users can focus it to scroll.
          { type: 'element', tagName: 'div', properties: { className: ['active-table-scroll'], role: 'region', tabIndex: 0, ariaLabel: title }, children: [
            { type: 'element', tagName: 'table', properties: {}, children: [
              { type: 'element', tagName: 'caption', properties: { className: ['active-chart-title', ...(attrs.caption === 'hidden' ? ['active-visually-hidden'] : [])] }, children: [{ type: 'text', value: title }] },
              { type: 'element', tagName: 'thead', properties: {}, children: [{ type: 'element', tagName: 'tr', properties: {}, children: columns.map((c): ElementContent => ({
                type: 'element', tagName: 'th', properties: { scope: 'col', dataActiveCell: c.expression, ...(c.spec !== undefined ? { dataActiveFormat: c.spec } : {}), ...(c.units?.prefix !== undefined ? { dataActiveCellPrefix: c.units.prefix } : {}), ...(c.units?.suffix !== undefined ? { dataActiveCellSuffix: c.units.suffix } : {}), ...(c.tone?.good !== undefined ? { dataActiveCellGood: c.tone.good } : {}), ...(c.tone?.bad !== undefined ? { dataActiveCellBad: c.tone.bad } : {}) }, children: [{ type: 'text', value: c.header }],
              })) }] },
              { type: 'element', tagName: 'tbody', properties: {}, children: (built?.rows ?? []).map(toHast) },
            ] },
          ] },
          { type: 'element', tagName: 'p', properties: { className: ['active-chart-status'], hidden: !built?.status }, children: [{ type: 'text', value: built?.status ?? '' }] },
        ],
      };
    }

    /**
     * A generated :::bars (#365): the chart's one ::bar[Label {{row.…}}] line, with value= (plain) or followed by
     * ::segment lines (stacked), is the template of every row. The row count is live; everything else is as in a
     * written chart (#160, #364), whose rows these are, so the server draws them the same way.
     */
    function generatedBarsChart(node: ContainerDirective): void {
      const attrs = node.attributes ?? {};
      const shown = isVisible(node);
      const fail = (message: string, where: { position?: Root['position'] } = node) => {
        if (shown) report({ message, severity: 'error' }, at(where));
        node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
        node.children = [];
      };
      if (Object.keys(attrs).some(key => ![...GENERATOR_KEYS, 'labels', 'format', 'max', 'direction', 'stack'].includes(key))) return fail('a generated bars chart accepts only from, next, rows, until, limit, every, labels, format, max, direction and stack');
      const gen = generatorOf(attrs, 'bars chart');
      if (typeof gen === 'string') return fail(gen);
      const rest = node.children.slice(1);
      const template = rest[0];
      if (template?.type !== 'leafDirective' || template.name !== 'bar')
        return fail('a generated bars chart starts with one ::bar[Label {{row.…}}] line: the template of every bar', template ?? node);
      const segments: LeafDirective[] = [];
      for (const row of rest.slice(1)) {
        if (row.type === 'leafDirective' && row.name === 'bar') return fail('a generated bars chart has one ::bar line, the template of every bar; its rows come from from= and next=, or rows=', row);
        if (row.type !== 'leafDirective' || row.name !== 'segment') return fail('a generated bars chart has one ::bar line, optionally followed by ::segment lines', row);
        segments.push(row);
      }
      const segmented = segments.length > 0;
      const direction = (attrs.direction ?? 'right') as BarDirection;
      if (!BAR_DIRECTIONS.includes(direction)) return fail(`unknown direction "${attrs.direction ?? ''}" (use right or up)`);
      if (attrs.stack !== undefined && !segmented) return fail('stack needs stacked bars: ::segment lines after the ::bar line');
      const stack = (attrs.stack ?? 'sum') as BarStack;
      if (!BAR_STACKS.includes(stack)) return fail(`unknown stack "${attrs.stack ?? ''}" (use sum or percent)`);
      const labels = (attrs.labels ?? (segmented ? 'total' : 'value')) as BarLabels | StackLabels;
      if (segmented ? !STACK_LABELS.includes(labels as StackLabels) : !BAR_LABELS.includes(labels as BarLabels)) {
        if (labels === 'total') return fail('labels=total needs stacked bars (::segment lines); a plain bar shows its value with labels=value');
        return fail(`unknown labels "${attrs.labels ?? ''}" (use ${segmented ? 'total, value or none' : 'value or none'})`);
      }
      let format: Format = { kind: 'auto' };
      if (attrs.format !== undefined) {
        const parsed = parseFormat(attrs.format ?? undefined);
        if (typeof parsed === 'string') return fail(parsed);
        format = parsed;
      }
      let max: number | undefined;
      if (attrs.max !== undefined) {
        if (segmented && stack === 'percent') return fail('max has no effect with stack=percent: every bar fills the scale');
        const parsed = constantControlValue((attrs.max ?? '').trim(), 'max');
        if (typeof parsed === 'string') return fail(parsed);
        if (!(parsed > 0)) return fail('max must be greater than 0');
        max = parsed;
      }
      const heading = chartTitle(node, shown);
      // The title in messages is a live title's source (#392); the list's aria-label has its current text.
      const title = heading.name;
      if (!heading.content.length) return fail('bars needs a nonempty bracket title, e.g. :::bars[Monthly costs]');
      // The template's label: text with live {{expr | fmt}} placeholders that read row.
      const label: LabelPart[] = [];
      {
        const source = labelSource(template, file).trim();
        const scan = scanPlaceholders(source, { escapes: true });
        if (scan.unclosed !== undefined) return fail('unclosed {{ in the bar label', template);
        if (scan.malformed !== undefined) return fail('malformed {{…}} in the bar label: inner braces must form a Calc block, as in {{ { y = 2; y } }}', template);
        for (const piece of scan.parts) {
          if (typeof piece === 'string') { label.push(piece); continue; }
          if (label.filter(p => typeof p !== 'string').length >= MAX_FLOW_PLACEHOLDERS) return fail(`a bar label can have at most ${MAX_FLOW_PLACEHOLDERS} {{…}} placeholders`, template);
          if (++labelExpressions > 256) return fail('document exceeds 256 label expressions', template);
          const inner = piece.source.trim();
          if (!inner) return fail('malformed {{…}} in the bar label', template);
          const binding = numericBinding(inner);
          if (binding.problem) return fail(`in {{${inner}}}: ${binding.problem}`, template);
          label.push({ expression: binding.expression, ...(inner.includes('|') ? { format: inner.slice(inner.indexOf('|') + 1).trim() } : {}) });
        }
        if (!label.some(p => typeof p !== 'string' || p.trim())) return fail('the ::bar line needs a nonempty bracket label, e.g. ::bar[Year {{row.year}}]', template);
      }
      const ta = template.attributes ?? {};
      const t: BarsTemplate = { label, ...(ta.show !== undefined ? { show: (ta.show ?? '').trim() } : {}) } as BarsTemplate;
      if (ta.show !== undefined && !ta.show?.trim()) return fail("the bar's show needs a calc expression", template);
      if (!segmented) {
        if (!ta.value?.trim() || Object.keys(ta).some(key => !['value', 'color', 'show'].includes(key))) return fail('the ::bar line needs value= with a calc expression over row, and optionally color= and show=', template);
        const explicit = ta.color === undefined || ta.color === null ? undefined : parseSliceColor(ta.color, 'bar');
        if (typeof explicit === 'string') return fail(explicit, template);
        Object.assign(t, { value: ta.value.trim(), color: explicit ?? 1 });
      } else {
        if (ta.value !== undefined) return fail('the ::bar line has value= and ::segment lines; give one or the other', template);
        if (Object.keys(ta).some(key => key !== 'show')) return fail('the ::bar line has segments, so it takes only show=; values and colors go on its ::segment lines', template);
        if (segments.length > MAX_SEGMENTS) return fail(`a bar has at most ${MAX_SEGMENTS} segments`, segments[MAX_SEGMENTS]!);
        const list: { label: string; value: string; color: number; show?: string }[] = [];
        for (const [s, seg] of segments.entries()) {
          const a = seg.attributes ?? {};
          if (!a.value?.trim() || Object.keys(a).some(key => !['value', 'color', 'show'].includes(key))) return fail('each segment needs value= with a calc expression over row, and optionally color= and show=', seg);
          // Every row's text names its segments, so a string in the name is repeated once per row.
          const name = controlLabel(seg, undefined, 1 + rowCapacity(gen.limit, gen.every)).trim();
          if (!name) return fail('each segment needs a nonempty bracket label', seg);
          if (list.some(x => x.label === name)) return fail(`segment "${name}" appears twice; the segments of a bar need different labels`, seg);
          const explicit = a.color === undefined || a.color === null ? undefined : parseSliceColor(a.color, 'segment');
          if (typeof explicit === 'string') return fail(explicit, seg);
          if (a.show !== undefined && !a.show?.trim()) return fail(`segment "${name}" show needs a calc expression`, seg);
          list.push({ label: name, value: a.value.trim(), color: sliceColor(s, explicit), ...(a.show !== undefined ? { show: (a.show ?? '').trim() } : {}) });
        }
        Object.assign(t, { segments: list });
      }
      // Only the label placeholders, the first cells, may be strings (#605).
      const labelCells = barsLabelCells(t);
      const rows = session.compileRows({ ...rowsSpec(gen, barsCells(t)), displayColumns: labelCells, missing: barsMissingCells(t) });
      const chain = chainProblem(rows);
      if (chain) return fail(`bars "${title}": ${chain}`);
      const cellProblems = rows.problems.filter(p => typeof p.part === 'number');
      // A value's or a show condition's problem is named before the label's.
      const cellProblem = cellProblems.find(p => (p.part as number) >= labelCells) ?? cellProblems[0];
      if (cellProblem) {
        // Which line the expression is on, in barsCells order: label placeholders (below 0 here), values, show conditions.
        const i = (cellProblem.part as number) - labelCells, nValues = t.segments ? t.segments.length : 1;
        const shows: LeafDirective[] = [...(t.show !== undefined ? [template] : []), ...segments.filter(seg => seg.attributes?.show !== undefined)];
        const where = i < 0 ? template : i < nValues ? (t.segments ? segments[i]! : template) : shows[i - nValues]!;
        const what = i < 0 ? 'label' : i < nValues ? (t.segments ? `segment "${t.segments[i]!.label}"` : 'value') : 'show';
        return fail(`bars "${title}", ${what}: ${cellProblem.diagnostic.message}`, where);
      }
      const placeholders = label.filter(p => typeof p !== 'string');
      if ([...rows.stringColumns ?? []].some(i => placeholders[i]!.format !== undefined)) return fail(`bars "${title}", label: format requires a number`, template);
      const cost = rowCapacity(gen.limit, gen.every) * (t.segments?.length ?? 1);
      if (barItems + cost > MAX_BAR_ITEMS) {
        const message = `document exceeds ${MAX_BAR_ITEMS} bars and segments in total (this generated chart can show ${cost})`;
        if (!shown) report({ message, severity: 'error' }, at(node));
        return fail(message);
      }
      barItems += cost;
      warnRowShadow(node, 'chart');
      const result = shown ? rows.evaluate(gen.limit, gen.every) : undefined;
      const built = result ? generatedBars(t, result, { stack, labels, format, locale: options.locale, max, limit: gen.limit, hasUntil: gen.until !== undefined }, textOutput) : undefined;
      if (result) {
        reportRows(node, `bars "${title}"`, result, gen.limit, gen.until !== undefined);
        reportRowsLength(node, `bars "${title}"`, rows, gen);
        const p = built!.problem;
        if (p) {
          const where = p.where === 'label' ? template : p.where === 'show' ? (p.segment >= 0 ? segments[p.segment]! : template) : (p.segment >= 0 ? segments[p.segment]! : template);
          const what = p.where === 'label' ? 'label' : `${p.segment >= 0 ? `segment "${t.segments![p.segment]!.label}"` : 'bar'}${p.where === 'show' ? ' show' : ''}`;
          report({ message: `bars "${title}", ${what} (row ${p.row + 1}): ${p.message}`, severity: 'error' }, at(where));
        }
      }
      node.children = [];
      const key: ElementContent[] = (t.segments ?? []).map((seg, s): ElementContent => ({
        type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], dataActiveColor: String(seg.color), dataActiveSegment: seg.value, ...(seg.show !== undefined ? { dataActiveShow: seg.show } : {}), ...(built && !built.key[s] ? { hidden: true } : {}) }, children: [
          { type: 'element', tagName: 'span', properties: { className: ['active-chart-swatch', `active-chart-c${seg.color}`] }, children: [] },
          { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: [{ type: 'text', value: seg.label }] },
        ],
      }));
      node.data = {
        hName: 'figure',
        hProperties: {
          className: ['active-chart', 'active-bars', ...(segmented ? ['active-bars-stacked'] : []), ...(direction === 'up' ? ['active-bars-up'] : [])], dataActiveChart: 'bars',
          ...(attrs.labels !== undefined ? { dataActiveBarLabels: labels } : {}),
          ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
          ...(max !== undefined ? { dataActiveBarMax: String(max) } : {}),
          ...(direction === 'up' ? { dataActiveBarDirection: 'up' } : {}),
          ...(segmented ? { dataActiveBarStack: stack } : { dataActiveBar: t.value!, dataActiveBarColor: String(t.color) }),
          ...rowProperties(gen), dataActiveRowLabel: JSON.stringify(label), ...(t.show !== undefined ? { dataActiveRowShow: t.show } : {}),
          ...(built?.values !== undefined ? { dataActiveBarValues: built.values } : {}),
        },
        hChildren: [
          caption(heading),
          { type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend', 'active-bars-list'], role: 'list', ariaLabel: `Bar chart: ${heading.text}`, ...(built?.empty ? { hidden: true } : {}) }, children: (built?.items ?? []).map(toHast) },
          ...(segmented ? [{ type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend', 'active-bars-key'], ariaHidden: 'true' }, children: key } as ElementContent] : []),
          { type: 'element', tagName: 'p', properties: { className: ['active-chart-status'], hidden: !built?.status }, children: [{ type: 'text', value: built?.status ?? '' }] },
        ],
      };
    }


    /**
     * :::line[Title]{from next until? limit every? format? min? max? x? xformat? xlabel?} with 1–8
     * ::series[Label]{value=expr color? show?} children (#365): one line per series over the generated rows, on one
     * value axis. The plot is aria-hidden; a real data table (x, then each series) is the text alternative, visually
     * hidden until "Show data" is opened. The row count is live; the series, colors, limit and scale ends are constant.
     */
    function line(node: ContainerDirective): void {
      const attrs = node.attributes ?? {};
      const shown = isVisible(node);
      const fail = (message: string, where: { position?: Root['position'] } = node) => {
        if (shown) report({ message, severity: 'error' }, at(where));
        node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
        node.children = [];
      };
      const allowed = [...GENERATOR_KEYS, 'format', 'min', 'max', 'x', 'xformat', 'xlabel'];
      if (Object.keys(attrs).some(key => !allowed.includes(key))) return fail('line accepts only from, next, rows, until, limit, every, format, min, max, x, xformat and xlabel');
      const gen = generatorOf(attrs, 'line chart');
      if (typeof gen === 'string') return fail(gen);
      const format = formatAttribute(attrs.format);
      if (typeof format === 'string') return fail(format);
      const xformat = formatAttribute(attrs.xformat);
      if (typeof xformat === 'string') return fail(`xformat: ${xformat}`);
      const end = (key: 'min' | 'max'): number | undefined | string => {
        if (attrs[key] === undefined) return undefined;
        const parsed = constantControlValue((attrs[key] ?? '').trim(), key);
        return typeof parsed === 'string' || Number.isFinite(parsed) ? parsed : `${key} must be a finite number`;
      };
      const min = end('min'), max = end('max');
      if (typeof min === 'string') return fail(min);
      if (typeof max === 'string') return fail(max);
      if (min !== undefined && max !== undefined && !(min < max)) return fail('min must be less than max');
      if (min === undefined && max !== undefined && !(max > 0)) return fail('max must be greater than 0 (the scale starts at 0 or below); give min too for a scale below 0');
      if (attrs.x !== undefined && !attrs.x?.trim()) return fail('x needs a calc expression over row, e.g. x=row.year');
      if (attrs.xlabel !== undefined && !attrs.xlabel?.trim()) return fail('xlabel needs text, e.g. xlabel=Year');
      const heading = chartTitle(node, shown);
      // The title in messages: a live title's source (#392).
      const title = heading.name;
      if (!heading.content.length) return fail('line needs a nonempty bracket title, e.g. :::line[Balance over time]');
      const lines = node.children.slice(1);
      const series: (LineTemplate['series'][number] & { name: string; key: string; content: ElementContent[]; node: LeafDirective; showCompiled?: ReturnType<typeof session.compile> })[] = [];
      for (const child of lines) {
        if (child.type !== 'leafDirective' || child.name !== 'series') return fail('line children must be ::series[Label]{value=expression}', child);
        if (series.length >= MAX_SERIES) return fail(`a line chart has at most ${MAX_SERIES} series`, child);
        const a = child.attributes ?? {};
        if (!a.value?.trim() || Object.keys(a).some(key => !['value', 'color', 'show'].includes(key))) return fail('each series needs value= with a calc expression over row, and optionally color= and show=', child);
        const seriesLabel = chartLabel(child, shown);
        const name = seriesLabel.name;
        if (!seriesLabel.content.length) return fail('each series needs a nonempty bracket label, e.g. ::series[Balance]{value=row.balance}', child);
        if (series.some(x => x.key === seriesLabel.key)) return fail(`series "${name}" appears twice; the series of a line chart need different labels`, child);
        const explicit = a.color === undefined || a.color === null ? undefined : parseSliceColor(a.color, 'series');
        if (typeof explicit === 'string') return fail(explicit, child);
        let showCompiled: ReturnType<typeof session.compile> | undefined;
        if (a.show !== undefined) {
          const compiled = liveAttribute(a.show, `series "${name}" show`);
          if (typeof compiled === 'string') return fail(compiled, child);
          showCompiled = compiled;
        }
        series.push({ label: seriesLabel.text, name, key: seriesLabel.key, content: seriesLabel.content, value: a.value.trim(), color: sliceColor(series.length, explicit), ...(a.show !== undefined ? { show: (a.show ?? '').trim() } : {}), node: child, ...(showCompiled ? { showCompiled } : {}) });
      }
      if (!series.length) return fail('line needs 1 to 8 ::series[Label]{value=expression} lines');
      const t: LineTemplate = { ...(attrs.x !== undefined ? { x: attrs.x!.trim() } : {}), series: series.map(({ label, value, color, show }) => ({ label, value, color, ...(show !== undefined ? { show } : {}) })) };
      const rows = session.compileRows({ ...rowsSpec(gen, lineCells(t)), missing: true });
      const chain = chainProblem(rows);
      if (chain) return fail(`line "${title}": ${chain}`);
      const cellProblem = rows.problems.find(p => typeof p.part === 'number');
      if (cellProblem) {
        const i = (cellProblem.part as number) - (t.x !== undefined ? 1 : 0);
        return i < 0 ? fail(`line "${title}", x: ${cellProblem.diagnostic.message}`) : fail(`line "${title}", series "${series[i]!.name}": ${cellProblem.diagnostic.message}`, series[i]!.node);
      }
      // The data table is most of the HTML: charged like a generated table, x plus one column per series.
      const cost = rowCapacity(gen.limit, gen.every) * (series.length + 1);
      if (tableCells + cost > MAX_TABLE_CELLS) {
        const message = `document exceeds ${MAX_TABLE_CELLS} generated table cells in total (this line chart can show ${cost})`;
        if (!shown) report({ message, severity: 'error' }, at(node));
        return fail(message);
      }
      tableCells += cost;
      warnRowShadow(node, 'line chart');
      const result = shown ? rows.evaluate(gen.limit, gen.every) : undefined;
      const shows = series.map(s => (shown ? s.showCompiled?.evaluate() : undefined));
      const built = result ? generatedLine(t, result, shows, { draw: false, format, xformat, locale: options.locale, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), limit: gen.limit, hasUntil: gen.until !== undefined }) : undefined;
      if (result) {
        reportRows(node, `line "${title}"`, result, gen.limit, gen.until !== undefined);
        reportRowsLength(node, `line "${title}"`, rows, gen);
        for (const p of built!.problems) {
          if (p.kind === 'x') report({ message: `line "${title}", x (row ${p.row + 1}): ${p.message}`, severity: 'error' }, at(node));
          else report({ message: `line "${title}", series "${series[p.series]!.name}"${p.kind === 'show' ? ': show' : ` (row ${p.row + 1})`}: ${p.message}`, severity: 'error' }, at(series[p.series]!.node));
        }
      }
      const isShown = (s: number) => !built || built.shown[s];
      const el = (tagName: string, properties: Element['properties'], children: ElementContent[] = []): ElementContent => ({ type: 'element', tagName, properties, children });
      const text = (value: string): ElementContent => ({ type: 'text', value });
      const xHeader = attrs.xlabel?.trim() || (t.x !== undefined ? 'x' : 'Row');
      node.children = [];
      node.data = {
        hName: 'figure',
        hProperties: {
          className: ['active-chart', 'active-line'], dataActiveChart: 'line', ...rowProperties(gen),
          ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
          ...(min !== undefined ? { dataActiveMin: String(min) } : {}), ...(max !== undefined ? { dataActiveMax: String(max) } : {}),
          ...(built?.values !== undefined ? { dataActiveLineValues: built.values } : {}),
        },
        hChildren: [
          caption(heading),
          // The legend and the plot are pictures of the table below, which is what assistive technology reads.
          el('ul', { className: ['active-chart-legend', 'active-line-key'], ariaHidden: 'true' }, series.map((s, i) => el('li', {
            className: ['active-chart-item'], dataActiveColor: String(s.color), ...(s.show !== undefined ? { dataActiveShow: s.show } : {}), ...(isShown(i) ? {} : { hidden: true }),
          }, [el('span', { className: ['active-chart-swatch', `active-chart-c${s.color}`] }), el('span', { className: ['active-chart-label'] }, s.content)]))),
          el('div', { className: ['active-line-plot'], ariaHidden: 'true' }, [
            el('div', { className: ['active-line-y'] }, (built?.yLabels ?? []).map(toHast)),
            el('div', { className: ['active-line-graph'] }),
            el('div', { className: ['active-line-x'] }, (built?.xLabels ?? []).map(toHast)),
            ...(attrs.xlabel !== undefined ? [el('div', { className: ['active-line-xlabel'] }, [text(xHeader)])] : []),
          ]),
          el('details', { className: ['active-line-toggle'] }, [el('summary', {}, [text('Show data')])]),
          el('div', { className: ['active-line-data'] }, [
            el('table', {}, [
              el('caption', {}, repeatLabel(heading.content, node)),
              el('thead', {}, [el('tr', {}, [
                el('th', { scope: 'col', ...(t.x !== undefined ? { dataActiveCell: t.x } : {}), ...(attrs.xformat !== undefined ? { dataActiveFormat: attrs.xformat ?? '' } : {}) }, [text(xHeader)]),
                ...series.map((s, i) => el('th', { scope: 'col', dataActiveCell: s.value, ...(isShown(i) ? {} : { hidden: true }) }, repeatLabel(s.content, s.node))),
              ])]),
              el('tbody', {}, (built?.rows ?? []).map(toHast)),
            ]),
          ]),
          el('p', { className: ['active-chart-status'], hidden: !built?.status }, [text(built?.status ?? '')]),
        ],
      };
    }

    /** A live expression from an attribute: compiled, or an error message for the directive. */
    function liveAttribute(raw: string | null | undefined, what: string): ReturnType<typeof session.compile> | string {
      if (!raw?.trim()) return `${what} needs a calc expression`;
      const compiled = session.compile(raw.trim(), 'value');
      const diagnostic = compiled.diagnostics[0];
      return diagnostic ? `${what}: ${diagnostic.message}` : compiled;
    }

    /** A title from the bracket label of a container (its first paragraph) or a leaf. */
    function titleOf(node: ContainerDirective | LeafDirective | TextDirective): string {
      if (node.type !== 'containerDirective') return controlLabel(node).trim();
      const label = node.children[0];
      return label?.type === 'paragraph' && label.data?.directiveLabel ? controlLabel(label).trim() : '';
    }

    function formatAttribute(raw: string | null | undefined): Format | string {
      return raw === undefined || raw === null ? { kind: 'auto' } : parseFormat(raw);
    }

    function caption(title: string | ChartLabel): ElementContent {
      return { type: 'element', tagName: 'figcaption', properties: { className: ['active-chart-title'] }, children: typeof title === 'string' ? [{ type: 'text', value: title }] : title.content };
    }

    /** A chart's title from its container's bracket label, with live values (#240); empty without one. */
    function chartTitle(node: ContainerDirective, shown: boolean): ChartLabel {
      const label = node.children[0];
      return label?.type === 'paragraph' && label.data?.directiveLabel ? chartLabel(label, shown) : { text: '', name: '', key: '', content: [] };
    }

    /**
     * :::numberline[Title]{min max ticks? format?} with ::point[Label]{value} and ::range[Label]{from to}
     * children (#167). The axis is constant; the marks are live. The SVG holds numbers, fixed classes and
     * formatted tick numbers only; labels are in the list beside it.
     */
    function numberline(node: ContainerDirective): void {
      const attrs = node.attributes ?? {};
      const fail = (message: string) => { showError(node, message); node.children = []; };
      if (Object.keys(attrs).some(key => !['min', 'max', 'ticks', 'format'].includes(key))) return fail('numberline accepts only min, max, ticks and format');
      if (attrs.min === undefined || attrs.max === undefined) return fail('numberline needs min= and max=');
      const min = constantControlValue((attrs.min ?? '').trim(), 'min');
      const max = constantControlValue((attrs.max ?? '').trim(), 'max');
      if (typeof min === 'string') return fail(min);
      if (typeof max === 'string') return fail(max);
      if (!(min < max)) return fail(`min must be less than max (got ${min} and ${max})`);
      let step: number | undefined;
      if (attrs.ticks !== undefined) {
        const parsed = constantControlValue((attrs.ticks ?? '').trim(), 'ticks');
        if (typeof parsed === 'string') return fail(parsed);
        if (!(parsed > 0)) return fail('ticks must be greater than 0');
        step = parsed;
      }
      const ticks = ticksOf(min, max, step);
      if (!ticks) return fail('ticks gives more than 50 ticks; use a larger step');
      const format = formatAttribute(attrs.format);
      if (typeof format === 'string') return fail(format);
      const title = titleOf(node);
      if (!title) return fail('numberline needs a nonempty bracket title, e.g. :::numberline[Fractions]{min=0 max=1}');
      const rows = node.children.slice(1);
      if (!rows.length || rows.length > MAX_MARKS) return fail(`numberline needs 1 to ${MAX_MARKS} points or ranges`);
      const shown = isVisible(node);
      type Row = { label: string; kind: 'point' | 'range'; exprs: string[]; color: number; results: Result[] };
      const items: Row[] = [];
      let points = 0;
      for (const row of rows) {
        if (row.type !== 'leafDirective' || (row.name !== 'point' && row.name !== 'range')) return fail('numberline children must be ::point[label]{value=…} or ::range[label]{from=… to=…}');
        const keys = row.name === 'point' ? ['value'] : ['from', 'to'];
        const rowAttrs = row.attributes ?? {};
        if (Object.keys(rowAttrs).some(key => key !== 'color' && !keys.includes(key))) return fail(`a ${row.name} accepts only ${keys.join(', ')} and color`);
        const rawColor = rowAttrs.color;
        const explicit = rawColor === undefined || rawColor === null ? undefined : parseSliceColor(rawColor, 'bar');
        if (typeof explicit === 'string') return fail(explicit.replace('bar color', `${row.name} color`));
        const name = controlLabel(row).trim();
        if (!name) return fail(`each ${row.name} needs a nonempty bracket label`);
        const exprs: string[] = [];
        const results: Result[] = [];
        for (const key of keys) {
          const compiled = liveAttribute(rowAttrs[key], `${row.name} "${name}" ${key}`);
          if (typeof compiled === 'string') { if (shown || !rowAttrs[key]?.trim()) return fail(compiled); exprs.push(rowAttrs[key]!.trim()); results.push({ kind: 'value', value: 0 }); continue; }
          exprs.push(rowAttrs[key]!.trim());
          results.push(shown ? compiled.evaluate() : { kind: 'value', value: 0 });
        }
        const color = explicit ?? (row.name === 'point' ? (points % 7) + 1 : 8);
        if (row.name === 'point') points++;
        items.push({ label: name, kind: row.name, exprs, color, results });
      }
      // Charged only for a number line that renders, like grid cells; reported even in a hidden branch.
      const cost = ticks.length + items.length;
      if (numberlineItems + cost > MAX_NUMBERLINE_ITEMS) {
        const message = `document exceeds ${MAX_NUMBERLINE_ITEMS} number-line ticks and marks in total`;
        if (!shown) report({ message, severity: 'error' }, at(node));
        return fail(message);
      }
      numberlineItems += cost;
      let error: { index: number; message: string } | undefined;
      for (const [index, item] of items.entries()) {
        const bad = item.results.find(r => r.kind === 'error' || !Number.isFinite(r.value));
        if (bad && shown) { error = { index, message: bad.kind === 'error' ? bad.message : 'a value must be a finite number' }; break; }
      }
      if (error) report({ message: `${items[error.index]!.kind} "${items[error.index]!.label}": ${error.message}`, severity: 'error' }, at(rows[error.index]!));
      const values = (item: Row) => item.results.map(r => (r.kind === 'value' ? r.value : NaN));
      const text = (item: Row) => {
        const [a, b] = values(item).map(v => formatNumber(v, format, options.locale));
        return item.kind === 'point' ? a! : `${a} to ${b}`;
      };
      const marks: Mark[] = items.map(item => item.kind === 'point'
        ? { kind: 'point', value: values(item)[0]!, color: item.color }
        : { kind: 'range', from: values(item)[0]!, to: values(item)[1]!, color: item.color });
      const drawing = shown && !error ? numberLine(min, max, ticks, marks, format, options.locale) : undefined;
      node.children = [];
      node.data = {
        hName: 'figure',
        hProperties: {
          className: ['active-chart', 'active-numberline'], dataActiveChart: 'numberline',
          dataActiveMin: String(min), dataActiveMax: String(max), ...(step !== undefined ? { dataActiveTicks: String(step) } : {}),
          ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
        },
        hChildren: [
          caption(title),
          // The drawing goes in after sanitizing (rehypeActivePies), from this checked JSON.
          { type: 'element', tagName: 'div', properties: { className: ['active-visual-graphic'], ...(drawing ? { dataActiveSvg: JSON.stringify(drawing) } : {}) }, children: [] },
          { type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend', 'active-marks-list'], role: 'list', ariaLabel: `Number line: ${title}` }, children: items.map((item, i): ElementContent => ({
            type: 'element', tagName: 'li', properties: {
              className: ['active-chart-item'], dataActiveColor: String(item.color),
              ...(item.kind === 'point' ? { dataActivePoint: item.exprs[0] } : { dataActiveFrom: item.exprs[0], dataActiveTo: item.exprs[1] }),
            },
            children: [
              { type: 'element', tagName: 'span', properties: { className: ['active-chart-swatch', `active-chart-c${item.color}`, ...(item.kind === 'range' ? ['active-chart-swatch-range'] : [])] }, children: [] },
              { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: [{ type: 'text', value: item.label }] },
              { type: 'element', tagName: 'span', properties: { className: ['active-chart-share', ...(error?.index === i ? ['active-error'] : [])] }, children: [{ type: 'text', value: !shown ? '' : error ? (error.index === i ? `⚠ ${error.message}` : '') : text(item) }] },
            ],
          })) },
        ],
      };
    }

    /** ::meter[Label]{value min? max? low? high? optimum? format?} and inline :meter (#168): a native <meter>. */
    function meter(node: LeafDirective | TextDirective): void {
      const attrs = node.attributes ?? {};
      const keys = ['value', 'min', 'max', 'low', 'high', 'optimum', 'format'];
      if (Object.keys(attrs).some(key => !keys.includes(key))) return showError(node, 'meter accepts only value, min, max, low, high, optimum and format');
      const label = titleOf(node);
      if (!label) return showError(node, 'meter needs a nonempty bracket label, e.g. ::meter[Score]{value=score}');
      const limits: Record<string, number> = { min: 0, max: 1 };
      for (const key of ['min', 'max', 'low', 'high', 'optimum']) {
        if (attrs[key] === undefined) continue;
        const parsed = constantControlValue((attrs[key] ?? '').trim(), key);
        if (typeof parsed === 'string') return showError(node, parsed);
        limits[key] = parsed;
      }
      const { min, max, low, high, optimum } = limits as { min: number; max: number; low?: number; high?: number; optimum?: number };
      if (!(min < max)) return showError(node, `min must be less than max (got ${min} and ${max})`);
      for (const [key, v] of Object.entries({ low, high, optimum })) if (v !== undefined && (v < min || v > max)) return showError(node, `${key} must be between min and max`);
      if (low !== undefined && high !== undefined && low > high) return showError(node, 'low must not be greater than high');
      const format = formatAttribute(attrs.format);
      if (typeof format === 'string') return showError(node, format);
      const compiled = liveAttribute(attrs.value, 'meter value');
      const shown = isVisible(node);
      if (typeof compiled === 'string') { if (shown || !attrs.value?.trim()) return showError(node, compiled); }
      const result: Result = shown && typeof compiled !== 'string' ? compiled.evaluate() : { kind: 'value', value: min };
      const ok = result.kind === 'value' && Number.isFinite(result.value);
      const message = result.kind === 'error' ? result.message : 'the value must be a finite number';
      if (shown && !ok) report({ message: `meter "${label}": ${message}`, severity: 'error' }, at(node));
      node.data = {
        hName: node.type === 'leafDirective' ? 'div' : 'span',
        hProperties: { className: ['active-meter'], dataActiveMeter: attrs.value!.trim(), ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}) },
        hChildren: [
          { type: 'element', tagName: 'span', properties: { className: ['active-meter-label'] }, children: [{ type: 'text', value: label }] },
          { type: 'element', tagName: 'meter', properties: {
            min: String(min), max: String(max),
            ...(low !== undefined ? { low: String(low) } : {}), ...(high !== undefined ? { high: String(high) } : {}), ...(optimum !== undefined ? { optimum: String(optimum) } : {}),
            ...(shown && ok ? { value: String((result as { value: number }).value) } : {}), ariaLabel: label,
          }, children: [] },
          { type: 'element', tagName: 'span', properties: { className: ['active-meter-value', ...(shown && !ok ? ['active-error'] : [])] }, children: [{ type: 'text', value: !shown ? '' : ok ? formatNumber((result as { value: number }).value, format, options.locale) : `⚠ ${message}` }] },
        ],
      };
      node.children = [];
    }

    /** ::grid[Label]{total filled columns? color?} (#169): N out of M as a grid of cells, all plain HTML. */
    function grid(node: LeafDirective): void {
      const attrs = node.attributes ?? {};
      if (Object.keys(attrs).some(key => !['total', 'filled', 'columns', 'color'].includes(key))) return showError(node, 'grid accepts only total, filled, columns and color');
      const label = titleOf(node);
      if (!label) return showError(node, 'grid needs a nonempty bracket label, e.g. ::grid[Chance of rain]{total=100 filled=rain}');
      const total = constantControlValue((attrs.total ?? '').trim(), 'total');
      if (attrs.total === undefined || typeof total === 'string') return showError(node, typeof total === 'string' && attrs.total !== undefined ? total : 'grid needs total= (a whole number from 1 to 400)');
      if (!Number.isInteger(total) || total < 1 || total > MAX_GRID) return showError(node, `total must be a whole number from 1 to ${MAX_GRID}`);
      let columns = Math.min(total, 10);
      if (attrs.columns !== undefined) {
        const parsed = constantControlValue((attrs.columns ?? '').trim(), 'columns');
        if (typeof parsed === 'string') return showError(node, parsed);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) return showError(node, 'columns must be a whole number from 1 to 20');
        columns = parsed;
      }
      const rawColor = attrs.color;
      const explicit = rawColor === undefined || rawColor === null ? undefined : parseSliceColor(rawColor, 'bar');
      if (typeof explicit === 'string') return showError(node, explicit.replace('bar color', 'grid color'));
      const color = explicit ?? 1;
      const compiled = liveAttribute(attrs.filled, 'grid filled');
      const shown = isVisible(node);
      if (typeof compiled === 'string') { if (shown || !attrs.filled?.trim()) return showError(node, compiled); }
      const result: Result = shown && typeof compiled !== 'string' ? compiled.evaluate() : { kind: 'value', value: 0 };
      const filled = result.kind === 'error' ? result.message : gridFilled(result.value, total);
      if (shown && typeof filled === 'string') report({ message: `grid "${label}": ${filled}`, severity: 'error' }, at(node));
      const count = shown && typeof filled === 'number' ? filled : 0;
      // Charged only for a grid that renders its cells; reported even in a hidden branch, since it is
      // about the document, not the branch.
      if (gridCells + total > MAX_GRID_CELLS) {
        const message = `document exceeds ${MAX_GRID_CELLS} grid cells in total`;
        if (!shown) report({ message, severity: 'error' }, at(node));
        return showError(node, message);
      }
      gridCells += total;
      node.children = [];
      node.data = {
        hName: 'figure',
        hProperties: { className: ['active-chart', 'active-grid'], dataActiveChart: 'grid', dataActiveGrid: attrs.filled!.trim(), dataActiveGridTotal: String(total) },
        hChildren: [
          caption(label),
          { type: 'element', tagName: 'div', properties: { className: ['active-grid-cells', `active-grid-cols-${columns}`], ariaHidden: 'true' }, children: Array.from({ length: total }, (_, i): ElementContent => ({
            type: 'element', tagName: 'span', properties: { className: ['active-grid-cell', `active-chart-c${color}`, ...(i < count ? ['active-grid-on'] : [])] }, children: [],
          })) },
          { type: 'element', tagName: 'p', properties: { className: ['active-grid-text', ...(shown && typeof filled === 'string' ? ['active-error'] : [])] }, children: [{ type: 'text', value: !shown ? '' : typeof filled === 'string' ? `⚠ ${filled}` : `${count} of ${total}` }] },
        ],
      };
    }

    /** ::triangle, ::rect and ::circle (#171): a shape drawn to scale from live sizes. */
    function shape(node: LeafDirective, kind: ShapeKind): void {
      const attrs = node.attributes ?? {};
      const args = SHAPE_ARGS[kind];
      if (Object.keys(attrs).some(key => !args.includes(key) && key !== 'labels' && key !== 'format')) return showError(node, `${kind} accepts only ${args.join(', ')}, labels and format`);
      const title = titleOf(node);
      if (!title) return showError(node, `${kind} needs a nonempty bracket title, e.g. ::${kind}[Title]{…}`);
      const names = attrs.labels === undefined ? [...SHAPE_NAMES[kind]] : (attrs.labels ?? '').split(',').map(s => s.trim());
      if (names.length !== SHAPE_NAMES[kind].length || !names.every(n => SHAPE_LABEL.test(n))) {
        return showError(node, `labels needs ${SHAPE_NAMES[kind].length} comma-separated names of up to 8 letters, digits or spaces, e.g. labels="${SHAPE_NAMES[kind].join(', ')}"`);
      }
      const format = formatAttribute(attrs.format);
      if (typeof format === 'string') return showError(node, format);
      const shown = isVisible(node);
      const exprs: string[] = [];
      const results: Result[] = [];
      for (const key of args) {
        // The triangle's angle is optional: 90 degrees.
        const raw = key === 'angle' && attrs.angle === undefined ? '90' : attrs[key];
        const compiled = liveAttribute(raw, `${kind} ${key}`);
        if (typeof compiled === 'string') { if (shown || !raw?.trim()) return showError(node, compiled); }
        exprs.push(raw!.trim());
        results.push(shown && typeof compiled !== 'string' ? compiled.evaluate() : { kind: 'value', value: 1 });
      }
      const failed = results.findIndex(r => r.kind === 'error');
      const values = results.map(r => (r.kind === 'value' ? r.value : NaN));
      const problem = !shown ? undefined : failed >= 0 ? `${args[failed]}: ${(results[failed] as { message: string }).message}` : shapeProblem(kind, values);
      if (problem) report({ message: `${kind} "${title}": ${problem}`, severity: 'error' }, at(node));
      const drawing = shown && !problem ? shapeDrawing(kind, values, names) : undefined;
      node.children = [];
      node.data = {
        hName: 'figure',
        hProperties: {
          className: ['active-chart', 'active-shape'], dataActiveChart: 'shape', dataActiveShape: kind,
          dataActiveArgs: JSON.stringify(exprs), dataActiveLabels: names.join(','),
          ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
        },
        hChildren: [
          caption(title),
          { type: 'element', tagName: 'div', properties: { className: ['active-visual-graphic', 'active-shape-graphic'], ...(drawing ? { dataActiveSvg: JSON.stringify(drawing) } : {}) }, children: [] },
          { type: 'element', tagName: 'p', properties: { className: ['active-shape-text', ...(problem ? ['active-error'] : [])] }, children: [{ type: 'text', value: !shown ? '' : problem ? `⚠ ${problem}` : shapeText(kind, values, names, format, options.locale) }] },
        ],
      };
    }

    /**
     * :::flow[Title]{direction=down|right} with ::node[Label]{id=… shape=… active=expr} and
     * ::edge[Label]{from=… to=… active=expr} children (#162). Nodes are HTML placed on a CSS grid by fixed
     * classes; the edges are one SVG added after sanitizing from numbers only. A visually hidden list
     * (one item per node with its outgoing edges) is the text alternative. Labels are plain text with live
     * {{expr | format}} placeholders, rendered like :value; active= toggles the active-flow-on class.
     */
    function flow(node: ContainerDirective): void {
      const attrs = node.attributes ?? {};
      const shown = isVisible(node);
      const fail = (message: string, where: { position?: Root['position'] } = node): void => {
        if (shown) report({ message, severity: 'error' }, at(where));
        node.children = [];
        node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
      };
      if (Object.keys(attrs).some(key => key !== 'direction')) return fail('flow accepts only direction (down or right)');
      const direction = (attrs.direction ?? 'down') as FlowDirection;
      if (!FLOW_DIRECTIONS.includes(direction)) return fail(`unknown direction "${attrs.direction ?? ''}" (use down or right)`);
      const label = node.children[0];
      const hasTitle = label?.type === 'paragraph' && label.data?.directiveLabel;
      const title = hasTitle ? controlLabel(label).trim() : '';
      if (!title) return fail('flow needs a nonempty bracket title, e.g. :::flow[Loan decision]');
      type Part = string | { expression: string; spec: string | undefined; format: Format; result: NumberResult };
      type Active = { expression: string; on: boolean } | undefined;
      const nodes: { id: string; shape: FlowShape; label: Part[]; active: Active; source: RootContent }[] = [];
      const edges: { from: string; to: string; label: Part[]; active: Active; source: RootContent }[] = [];
      const ids = new Map<string, number>();
      /** Plain text with up to MAX_FLOW_PLACEHOLDERS {{expr | format}} placeholders; a string is a problem. */
      const parseLabel = (child: LeafDirective): Part[] | string => {
        const source = labelSource(child, file).trim();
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
          if (++labelExpressions > 256) return 'document exceeds 256 label expressions';
          const inner = piece.source.trim();
          if (!inner) return 'malformed {{…}} in a label';
          const binding = numericBinding(inner);
          if (binding.problem) return `in {{${inner}}}: ${binding.problem}`;
          const compiled = session.compile(binding.expression, 'value', undefined, SHOWS_MISSING);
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
        const compiled = session.compile(expression, 'value');
        const diagnostic = compiled.diagnostics[0];
        if (diagnostic) return `active: ${diagnostic.message}`;
        const result: Result = shown ? compiled.evaluate() : { kind: 'value', value: 0 };
        // An evaluation error leaves the item unhighlighted, with a positioned diagnostic.
        if (result.kind === 'error' && shown) report({ message: `${what} active: ${result.message}`, severity: 'error' }, at(child));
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
        [text(shown ? show(part.result, part.format) : '')],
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

    /** A constant label as plain text. `copies`: how many times the page repeats it, for the budget of Calc text. */
    function controlLabel(node: ControlDirective | Paragraph, optionValue?: ChoiceValue, copies = 1): string {
      const directive = nestedLabelControl(node);
      if (directive) {
        report({
          message: `:${directive.name} does not run inside a label. Use {{constant}} for a fixed value or put :value beside the chart or control for a live result`,
          severity: 'warning',
        }, at(directive));
      }
      const source = labelSource(node, file);
      if (!source.includes('{{')) return labelText(node, file);
      const literals = typeof optionValue === 'number' ? new Map([['value', optionValue]]) : undefined;
      const limit = Math.min(4096, (options.limits ?? DEFAULT_LIMITS).maxSourceLength);
      const fail = (message: string) => {
        report({ message: `control label: ${message}`, severity: 'error' }, at(node));
        return source;
      };
      if (source.length > limit) return fail('interpolated label exceeds the source limit');
      let rendered = '';
      const scan = scanPlaceholders(source, { escapes: true });
      if (scan.unclosed !== undefined) return fail('unclosed interpolation');
      if (scan.malformed !== undefined) return fail('malformed interpolation: inner braces must form a Calc block, as in {{ { y = 2; y } }}');
      for (const piece of scan.parts) {
        if (typeof piece === 'string') { rendered += piece; continue; }
        if (++labelExpressions > 256) return fail('document exceeds 256 label expressions');
        const placeholder = piece.source.trim();
        if (!placeholder) return fail('malformed interpolation');
        const { expression, format, problem } = numericBinding(placeholder);
        if (problem) return fail(problem);
        if (typeof optionValue === 'string' && expression === 'value') {
          if (format) return fail('a string option cannot have a numeric format');
          // Append after scanning. The option itself never becomes Calc or Markdown source.
          const result = textOutput.accept({ kind: 'string', value: optionValue });
          if (result.kind === 'error') return fail(result.message);
          rendered += result.value;
          continue;
        }
        const compiled = session.compileDisplay(expression, 'control-label', literals);
        if (typeof optionValue === 'string' && compiled.sourceDeps.has('value'))
          return fail('use {{value}} alone to show a string option');
        const diagnostic = compiled.diagnostics[0];
        if (diagnostic) return fail(diagnostic.message + blockSpaceHint(source, piece));
        if (readsInput(compiled)) return fail('interpolation depends on a Calc input. Control labels use constants. Use :value beside the control to show a live result');
        if (compiled.string) {
          // A string that reads no input is a constant (#605): plain text, never Markdown, Calc or HTML.
          if (format) return fail('format requires a number');
          const result = textOutput.accept(compiled.evaluate(), undefined, copies);
          if (result.kind !== 'string') return fail(result.kind === 'error' ? result.message : 'interpolation needs a constant');
          rendered += result.value;
          continue;
        }
        if (compiled.constant === undefined || !Number.isFinite(compiled.constant)) {
          const result = compiled.evaluate();
          return fail(result.kind === 'error' ? result.message : 'interpolation needs a proven finite numeric constant');
        }
        rendered += formatNumber(compiled.constant, format, options.locale);
      }
      return rendered;
    }

    /**
     * Whether an expression reads an input: directly, through a definition, through a computed array (only `deps`
     * sees those) or as an array inside a record input. A computed array counts as a whole, so an element that
     * happens to be constant in an array that reads an input is refused too.
     */
    function readsInput(compiled: { deps: ReadonlySet<string>; sourceDeps: ReadonlySet<string> }): boolean {
      const deps = [...compiled.sourceDeps, ...compiled.deps];
      return deps.some(name => inputDependent.has(name)) || structuredInputsRead(program, deps).length > 0;
    }

    /**
     * A chart title or item label (#240). Without live values it is exactly controlLabel's text. With a
     * :value[expr]{format=…} or a non-constant {{expr | format}} the label is taken as written (as labels with
     * {{…}} are), constant placeholders are filled in, and each live value is the span a flow label uses for
     * its placeholders, so the runtime's value views update it. `text` is the current text (for text
     * alternatives), `name` is the label in messages (a live label's source, #392), `key` identifies the label for
     * duplicate and same-segments checks, and `content` is the label's markup: text nodes and live spans, never HTML
     * from the label. A string (#605), constant or not, is always such a span, with dir=auto as in :value. `copies`:
     * how many times the page repeats the label's text, for the budget of Calc text.
     */
    function chartLabel(node: LeafDirective | Paragraph, shown: boolean, copies = 1): ChartLabel {
      const values: TextDirective[] = [];
      labelValues(node, values);
      const source = labelSource(node, file);
      if (!values.length && !(source.includes('{{') && hasLivePlaceholder(source))) {
        const text = controlLabel(node).trim();
        return { text, name: text, key: text, content: text ? [{ type: 'text', value: text }] : [] };
      }
      // Controls (:slider, :edit …) still cannot run inside a label.
      const directive = nestedLabelControl(node, true);
      if (directive) {
        report({
          message: `:${directive.name} does not run inside a label. Use {{constant}} for a fixed value or put :value beside the chart or control for a live result`,
          severity: 'warning',
        }, at(directive));
      }
      const key = `\u0000${source.trim()}`;
      const plain = (text: string): ChartLabel => ({ text, name: text, key, content: text ? [{ type: 'text', value: text }] : [] });
      const fail = (message: string): ChartLabel => {
        report({ message: `chart label: ${message}`, severity: 'error' }, at(node));
        return plain(source.trim());
      };
      const limit = Math.min(4096, (options.limits ?? DEFAULT_LIMITS).maxSourceLength);
      if (source.length > limit) return fail('label exceeds the source limit');
      const base = node.children[0]?.position?.start.offset ?? 0;
      const parts: (string | ElementContent)[] = [];
      // Whether the text can change. If not, it is what identifies the label, as for a label written out.
      let varies = false;
      /** The text of a constant string in a hidden chart, whose span is empty. */
      const hiddenText = new Map<ElementContent, string>();
      const live = (expression: string, spec: string | undefined, format: Format, compiled: CompiledMissingExpression<DisplayResult>, where: { position?: Root['position'] }): ElementContent => {
        const result: ScalarResult = shown ? textOutput.accept(compiled.evaluate(), undefined, copies) : { kind: 'value', value: 0 };
        if (result.kind === 'error' && shown) report({ message: `chart label: ${expression}: ${result.message}`, severity: 'error' }, at(where));
        const fixed = compiled.string && !readsInput(compiled) ? compiled.evaluate() : undefined;
        varies ||= fixed?.kind !== 'string' || (shown && result.kind !== 'string');
        const element: ElementContent = {
          type: 'element', tagName: 'span',
          properties: { className: ['active-value', ...(result.kind === 'error' ? ['active-error'] : []), ...(result.kind === 'error' && result.message === STRING_OUTPUT_LIMIT ? ['active-text-limit'] : [])], ...(result.kind === 'string' ? { dir: 'auto' } : {}), dataActiveValue: expression, ...(spec ? { dataActiveFormat: spec } : {}) },
          children: [{ type: 'text', value: shown ? show(result, format) : '' }],
        };
        if (!shown && fixed?.kind === 'string') hiddenText.set(element, fixed.value);
        return element;
      };
      /** Text as written, with its {{…}} placeholders: constants filled in, the rest live. A string is a problem. */
      const scanText = (text: string): string | undefined => {
        const scan = scanPlaceholders(text, { escapes: true });
        if (scan.unclosed !== undefined) return 'unclosed interpolation';
        if (scan.malformed !== undefined) return 'malformed interpolation: inner braces must form a Calc block, as in {{ { y = 2; y } }}';
        for (const piece of scan.parts) {
          if (typeof piece === 'string') { parts.push(piece); continue; }
          if (++labelExpressions > 256) return 'document exceeds 256 label expressions';
          const placeholder = piece.source.trim();
          if (!placeholder) return 'malformed interpolation';
          const { expression, format, problem } = numericBinding(placeholder);
          if (problem) return problem;
          const compiled = session.compileDisplay(expression, 'value', undefined, SHOWS_MISSING);
          const diagnostic = compiled.diagnostics[0];
          if (diagnostic) return diagnostic.message + blockSpaceHint(text, piece);
          if (compiled.string) {
            if (format) return 'format requires a number';
            parts.push(live(expression, undefined, { kind: 'auto' }, compiled, node));
            continue;
          }
          if (compiled.constant !== undefined && Number.isFinite(compiled.constant)) { parts.push(formatNumber(compiled.constant, format ?? { kind: 'auto' }, options.locale)); continue; }
          if (!compiled.missing && !compiled.deps.size) {
            const result = compiled.evaluate();
            return result.kind === 'error' ? result.message : 'interpolation needs a proven finite numeric constant';
          }
          const spec = placeholder.includes('|') ? placeholder.slice(placeholder.indexOf('|') + 1).trim() : undefined;
          parts.push(live(expression, spec, format ?? { kind: 'auto' }, compiled, node));
        }
        return undefined;
      };
      let cursor = 0;
      for (const v of values) {
        const start = (v.position?.start.offset ?? base) - base, end = (v.position?.end.offset ?? base) - base;
        const problem = scanText(source.slice(cursor, start));
        if (problem) return fail(problem);
        cursor = end;
        if (++labelExpressions > 256) return fail('document exceeds 256 label expressions');
        // A :value in a label takes only format=; a problem shows ⚠ in its place, as a :value does.
        const expression = labelSource(v, file).trim();
        const attrs = v.attributes ?? {};
        const format = parseFormat(attrs.format ?? undefined);
        const compiled = session.compileDisplay(expression, 'value', undefined, SHOWS_MISSING);
        const problem2 = Object.keys(attrs).some(key => key !== 'format') ? 'a :value in a chart label accepts only format'
          : compiled.string && attrs.format !== undefined ? 'format requires a number'
          : typeof format === 'string' ? format : compiled.diagnostics[0]?.message;
        if (problem2) {
          // Reported whether or not the chart is shown, like an invalid {{…}}: it doesn't depend on values (#392).
          report({ message: `chart label: ${problem2}`, severity: 'error' }, at(v));
          varies = true;
          parts.push({ type: 'element', tagName: 'span', properties: { className: ['active-error'] }, children: [{ type: 'text', value: `⚠ ${problem2}` }] });
          continue;
        }
        parts.push(live(expression, attrs.format ?? undefined, format as Format, compiled, v));
      }
      const problem = scanText(source.slice(cursor));
      if (problem) return fail(problem);
      // Trim like the plain label; adjacent text merges into one node.
      const first = parts[0], last = parts.at(-1);
      if (typeof first === 'string') parts[0] = first.trimStart();
      if (typeof last === 'string') parts[parts.length - 1] = (parts.length === 1 ? parts[0] as string : last).trimEnd();
      const content: ElementContent[] = [];
      for (const part of parts) {
        if (typeof part !== 'string') { content.push(part); continue; }
        if (!part) continue;
        const prev = content.at(-1);
        if (prev?.type === 'text') prev.value += part;
        else content.push({ type: 'text', value: part });
      }
      const textOf = (c: ElementContent): string => (c.type === 'text' ? c.value : c.type === 'element' ? c.children.map(t => (t.type === 'text' ? t.value : '')).join('') : '');
      const text = content.map(textOf).join('');
      const fixedText = content.map(c => hiddenText.get(c) ?? textOf(c)).join('');
      // A constant that is empty text leaves no label, so it gets the message of a missing one.
      return { text, name: source.trim(), key: varies ? key : fixedText, content: varies || fixedText.trim() ? content : [] };
    }

    /** A label's markup shown a second time (a line chart's data table): its strings are repeated text for the budget. */
    function repeatLabel(content: readonly ElementContent[], where: { position?: Root['position'] }): ElementContent[] {
      const copy = cloneContent(content);
      for (const c of copy) {
        const text = c.type === 'element' && c.properties.dir === 'auto' ? c.children[0] : undefined;
        if (c.type !== 'element' || text?.type !== 'text') continue;
        const result = textOutput.accept({ kind: 'string', value: text.value });
        if (result.kind !== 'error') continue;
        report({ message: `chart label: ${String(c.properties.dataActiveValue)}: ${result.message}`, severity: 'error' }, at(where));
        delete c.properties.dir;
        c.properties.className = ['active-value', 'active-error', 'active-text-limit'];
        text.value = `⚠ ${result.message}`;
      }
      return copy;
    }

    /** Whether a label's source has a {{…}} placeholder that is valid and a string, can be missing (#547) or is not a constant: a live value. */
    function hasLivePlaceholder(source: string): boolean {
      const scan = scanPlaceholders(source, { escapes: true });
      if (scan.unclosed !== undefined || scan.malformed !== undefined) return false;
      return scan.parts.some(piece => {
        if (typeof piece === 'string') return false;
        const { expression, problem } = numericBinding(piece.source.trim());
        if (problem || !expression) return false;
        const compiled = session.compileDisplay(expression, 'value', undefined, SHOWS_MISSING);
        return !compiled.diagnostics.length && (!!compiled.string || !!compiled.missing || (compiled.constant === undefined && compiled.deps.size > 0));
      });
    }

    function constantControlValue(raw: string, field: string): number | string {
      // Preserve the directive grammar's existing finite literal spellings.
      const literal = Number(raw);
      if (Number.isFinite(literal)) return literal;
      if (raw.length > (options.limits ?? DEFAULT_LIMITS).maxSourceLength) return `${field} expression exceeds the calc source limit`;
      const compiled = session.compile(raw, 'control-attribute');
      const diagnostic = compiled.diagnostics[0];
      if (diagnostic) return `${field} needs a finite numeric constant (${diagnostic.message})`;
      if (compiled.constant !== undefined) return compiled.constant;
      if (!compiled.deps.size) {
        const result = compiled.evaluate();
        if (result.kind === 'error') return `${field} needs a finite numeric constant (${result.message})`;
      }
      return `${field} needs a finite numeric constant proven within calc limits`;
    }

    function controlName(node: ControlDirective): string {
      return node.name === 'input' ? labelSource(node, file).trim() : (node.attributes?.input ?? '').trim();
    }

    function input(node: ControlDirective, attrs: Record<string, string | null | undefined>, accessibleLabel?: string, visibleLabel?: string): void {
      const name = controlName(node);
      const def = program.inputs.find(i => i.name === name);
      const fail = (message: string) => showError(node, message);
      const text = textInputs.get(name);
      if (text) {
        if (node.name !== 'edit') return fail(`${name} is a string input; use :edit for text`);
        if (text.choices) return fail(`${name} takes only listed strings; bind it with :::radio or :::select`);
        if (['min', 'max', 'step', 'format'].some(key => attrs[key] !== undefined))
          return fail('min, max, step and format require a number; use string length constraints in Calc for text');
        const current = session.get(name);
        const value = current?.kind === 'string' ? current.value : text.default;
        if (/[\r\n\0]/.test(value)) return fail('a text edit needs a single line without NUL');
        if (++textEditors > 64) return fail('too many text edits (limit 64)');
        renderInput(node, 'text', visibleLabel, {
          type: 'text', value, dataActiveInput: name, autoComplete: 'off', ariaLabel: accessibleLabel ?? name, ...applyProps(node),
        });
        return;
      }
      if (!def && brokenNote(node, name)) return;
      if (!def) return fail(arrayInputNames.has(name) ? `"${name}" is an array input; this control edits one number, so use :::checkbox` : program.names.has(name) ? `"${name}" is not an input, so it can't have a control` : `unknown input "${name}"${suggestion(name, controlInputs)}`);
      const widget = attrs.widget ?? 'number';
      if (widget !== 'number' && widget !== 'slider') return fail(`unknown widget "${widget}" (use number or slider)`);
      // A box or slider would offer values between the listed ones (#566).
      if (def.domain) return fail(`${name} takes only the values ${formatDomain(def.domain)}; bind it with :::radio or :::select, not ${node.name === 'input' ? ':input' : `:${node.name}`}`);
      const num = (key: string): number | undefined | string => {
        const raw = attrs[key];
        if (raw === undefined || raw === null || raw === '') return undefined;
        return constantControlValue(raw, key);
      };
      const min = num('min'), max = num('max'), step = num('step');
      for (const v of [min, max, step]) if (typeof v === 'string') return fail(v);
      const lo = (min as number | undefined) ?? def.range?.min;
      const hi = (max as number | undefined) ?? def.range?.max;
      if (def.range && ((lo !== undefined && lo < def.range.min) || (hi !== undefined && hi > def.range.max)))
        return fail(`${lo !== undefined && lo < def.range.min ? `min ${lo}` : `max ${hi}`} is outside ${name}'s range ${def.range.min}..${def.range.max}; min and max can only narrow it`);
      if (widget === 'slider' && (lo === undefined || hi === undefined)) return fail(`a slider needs a range: give ${name} "in a..b" or min and max`);
      if (lo !== undefined && hi !== undefined && lo > hi) return fail(`min ${lo} is greater than max ${hi}`);
      if (step !== undefined && (step as number) <= 0) return fail('step must be positive');
      // Several controls may edit one input (a number box and a slider); they stay in sync, so they must agree on the range.
      const first = controlled.get(name);
      if (first && (first.lo !== lo || first.hi !== hi)) {
        const range = (a: number | undefined, b: number | undefined) => `${a ?? '…'}..${b ?? '…'}`;
        return fail(`every control of ${name} must use the same range: ${range(first.lo, first.hi)}${first.line ? ` (line ${first.line})` : ''}, not ${range(lo, hi)}`);
      }
      const current = session.get(name);
      const shown = current?.kind === 'value' ? current.value : def.default;
      // The browser would silently clamp a value outside the control, and the page would disagree with the model.
      if ((lo !== undefined && shown < lo) || (hi !== undefined && shown > hi))
        return fail(`${name} starts at ${shown}, outside this control's range ${lo ?? '…'}..${hi ?? '…'}`);
      // A formatted number box (#190) is a text box that groups digits; it must be able to show every value it can hold.
      const boxSpec = widget === 'number' && node.name === 'edit' ? attrs.format ?? undefined : undefined;
      // A slider or number box whose step can't land on the starting value would snap it, and the page would
      // disagree with the model. An explicit step must fit; an inferred slider step falls back to "any".
      // HTML measures steps from min, or from the value attribute when there is no min.
      // A formatted box is a text box: the arrow keys and step buttons add the step to the current value (stepBox),
      // so nothing snaps and any start is fine.
      const base = lo ?? shown;
      if (step !== undefined && !boxSpec && !onStep(shown, base, step as number))
        return fail(offStepMessage(name, shown, base, step as number));
      const inferred = widget === 'slider' ? sliderStep(lo!, hi!) : undefined;
      const controlStep: number | string = (step as number | undefined) ?? (inferred !== undefined && onStep(shown, base, inferred) ? inferred : 'any');
      const boxFormat = boxSpec ? parseFormat(boxSpec) as Format : undefined;
      if (boxFormat) {
        const digits = boxFormat.kind === 'fixed' ? boxFormat.digits : 0;
        const decimals = (v: number) => { const text = String(v); const exp = /e-(\d+)$/.exec(text); return exp ? Number(exp[1]) + ((text.split('e')[0]!.split('.')[1] ?? '').length) : (text.split('.')[1] ?? '').length; };
        if (step !== undefined && decimals(step as number) > digits) return fail(`step ${step} needs more decimals than format=${boxSpec} shows`);
        if (decimals(shown) > digits) return fail(`${name} starts at ${shown}, which format=${boxSpec} can't show exactly`);
      }
      const label = visibleLabel ?? (accessibleLabel === undefined ? attrs.label ?? undefined : undefined);
      const boxText = boxFormat ? formatNumber(shown, boxFormat, options.locale) : undefined;
      const props: Record<string, string | number | boolean> = {
        type: widget === 'slider' ? 'range' : boxFormat ? 'text' : 'number', value: boxText ?? String(shown), dataActiveInput: name, ...applyProps(node),
        ...(lo !== undefined ? { min: lo } : {}), ...(hi !== undefined ? { max: hi } : {}),
        step: boxFormat && controlStep === 'any' ? 1 : controlStep,
        ...(boxFormat ? {
          role: 'spinbutton', dataActiveFormat: boxSpec!, ariaValueNow: shown, ariaValueText: boxText!,
          inputMode: lo !== undefined && lo >= 0 ? (boxFormat.kind === 'int' ? 'numeric' : 'decimal') : 'text',
          ...(lo !== undefined ? { ariaValueMin: lo } : {}), ...(hi !== undefined ? { ariaValueMax: hi } : {}),
          autoComplete: 'off',
        } : {}),
        // A slider's live output must not become part of its accessible name.
        ...(visibleLabel ? { ariaLabel: visibleLabel } : label ? {} : { ariaLabel: accessibleLabel ?? name }),
      };
      const binary = lo === 0 && hi === 1 && controlStep === 1;
      if (toggleNames.has(name) && !binary) return fail(toggleRangeError);
      if (!renderInput(node, widget, label, props, shown)) return;
      if (!first) controlled.set(name, { lo, hi, binary, line: node.position?.start.line });
      else if (!binary) first.binary = false;
    }

    /** Shared labels, disabled conditions and descriptions for text and numeric fields. */
    function renderInput(node: ControlDirective, widget: string, label: string | undefined,
      props: Record<string, string | number | boolean>, shown?: number): boolean {
      const name = controlName(node);
      const attrs = node.attributes ?? {};
      const fail = (message: string) => { showError(node, message); return false; };
      const children: ElementContent[] = [];
      if (label) children.push({ type: 'element', tagName: 'span', properties: { className: ['active-input-label'] }, children: [{ type: 'text', value: label }] });
      if (attrs.disabled !== undefined) {
        if (node.name === 'input') return fail('disabled needs :edit or :slider');
        const expression = attrs.disabled?.trim() ?? '';
        if (!expression) return fail('disabled needs a numeric condition');
        if (disabledChecks.size >= 256) return fail('too many disabled conditions (limit 256)');
        const compiled = session.compile(expression, 'disabled');
        const error = compiled.diagnostics.find(d => d.severity === 'error');
        if (error) return fail(`disabled: ${error.message}`);
        disabledChecks.set(node, { expression, disabledInput: name, deps: compiled.deps });
        const result = isVisible(node) ? compiled.evaluate() : undefined;
        props.dataActiveDisabled = expression;
        if (result?.kind !== 'value' || result.value !== 0) {
          props.disabled = true;
          props.dataActiveDisabledDefault = 'true';
        }
        const problem = result?.kind === 'error' ? `disabled: ${result.message}` : '';
        if (problem) report({ message: problem, severity: 'error' }, at(node));
        children.push({ type: 'element', tagName: 'span', properties: { className: problem ? ['active-error'] : [], dataActiveDisabledError: 'true', ariaLive: 'polite', hidden: !problem },
          children: problem ? [{ type: 'text', value: problem }] : [] });
      }
      // Literal text only. Keep descriptions out of the control's name and value.
      const describe = (part: 'prefix' | 'suffix' | 'help') => {
        const text = node.name === 'edit' ? attrs[part] : undefined;
        if (!text?.trim()) return;
        children.push({ type: 'element', tagName: 'span', properties: { className: [`active-edit-${part}`] }, children: [{ type: 'text', value: text }] });
        props['aria-description'] = [props['aria-description'], text.trim()].filter(Boolean).join(' ');
      };
      describe('prefix');
      children.push({ type: 'element', tagName: 'input', properties: props, children: [] });
      describe('suffix');
      describe('help');
      // The slider's own live number, unless the author hides it (output=none) to show it their own way.
      // :slider accepts output and format, legacy :input{widget=slider} format (#144); both are validated by the caller.
      const readable = node.name === 'slider';
      if (shown !== undefined && widget === 'slider' && !(readable && attrs.output === 'none')) {
        const spec = readable || node.name === 'input' ? attrs.format ?? undefined : undefined;
        const format = parseFormat(spec);
        children.push({ type: 'element', tagName: 'output', properties: { className: ['active-value'], dataActiveValue: name, ...(spec ? { dataActiveFormat: spec } : {}), ariaLive: 'polite' }, children: [{ type: 'text', value: formatNumber(shown, typeof format === 'string' ? undefined : format, options.locale) }] });
      }
      setControl(node, { type: 'element', tagName: 'label', properties: { className: ['active-input', `active-input-${widget}`] }, children });
      return true;
    }

    /**
     * A standalone control (::edit, ::slider, :::select) is its own paragraph, so it gets block spacing and a
     * line of its own in any host stylesheet; inline controls stay a bare label inside their sentence (#184).
     */
    function setControl(node: TextDirective | LeafDirective | ContainerDirective, label: Element): void {
      if (node.type === 'textDirective') node.data = { hName: label.tagName, hProperties: label.properties, hChildren: label.children };
      else node.data = { hName: 'p', hProperties: { className: ['active-control'] }, hChildren: [label] };
    }

    function value(node: TextDirective, attrs: Record<string, string | null | undefined>): void {
      const expr = labelSource(node, file).trim();
      const format = parseFormat(attrs.format ?? undefined);
      const compiled = session.compileDisplay(expr, 'value', undefined, SHOWS_MISSING);
      // Markdown ends the label at a `]` inside a string literal, and reads no label after an unbalanced `[` (#595).
      // Look ahead only when the label already failed, and no further than a literal can reach, so a long
      // line of valid values is not rescanned once per value.
      const unterminated = compiled.diagnostics[0]?.message === 'unterminated string literal';
      const end = node.position?.end.offset;
      const after = end !== undefined && (unterminated || !node.children.length)
        ? /^[^\n]*/.exec(String(file.value).slice(end, end + 8192))![0] : '';
      // Ordered index lookups, not a regex: `[`, then a quote, then another `[`, all before the first `]`.
      const close = after.indexOf(']');
      const open = after.startsWith('[') ? after.slice(1, close < 0 ? after.length : close) : '';
      const quote = open.indexOf('"');
      const cut = (unterminated && after.includes('"')) || (!node.children.length && quote >= 0 && open.includes('[', quote + 1));
      // Units (#635): literal text around a number, with the rules of a table column's (#607).
      const unitProblem = (['prefix', 'suffix'] as const).map(name => {
        const text = unitText(attrs[name]);
        return text !== undefined && !unitFits(text) ? `${name} can have at most ${MAX_UNIT_LENGTH} characters`
          : text !== undefined && compiled.string ? `${name} requires a number` : undefined;
      }).find(Boolean);
      const units = cellUnits(attrs.prefix, attrs.suffix);
      const problem = cut ? 'a [ or ] inside a string literal breaks the :value label; define the text as a named Calc value and use :value[name]'
        : compiled.string && attrs.format !== undefined ? 'format requires a number'
        : typeof format === 'string' ? format : unitProblem ?? compiled.diagnostics[0]?.message;
      // Other attributes were always ignored; say so, without changing what the page shows.
      const unknown = Object.keys(attrs).filter(key => !VALUE_KEYS.includes(key));
      // These checks don't depend on a value, so they are reported in a hidden block too, as for grids (#354).
      if (unknown.length) report({ message: `value accepts only format, prefix, suffix, good and bad; ${unknown.map(key => `"${key}"`).join(', ')} ${unknown.length === 1 ? 'is' : 'are'} ignored`, severity: 'warning' }, at(node));
      if (problem && isVisible(node)) return showError(node, problem);
      if (unitProblem && !isVisible(node)) report({ message: unitProblem, severity: 'error' }, at(node));
      const result: ScalarResult = isVisible(node) ? textOutput.accept(compiled.evaluate()) : { kind: 'value', value: 0 };
      if (compiled.string && result.kind === 'error') report({ message: result.message, severity: 'error' }, at(node));
      // Tone (#170): good= and bad= conditions; bad wins. Both are checked, and an error in either is reported
      // and gives no tone, as in the runtime. A missing number (#547) has no tone.
      const holds: Partial<Record<'good' | 'bad', boolean>> = {};
      let toneError = false;
      for (const key of ['bad', 'good'] as const) {
        if (attrs[key] === undefined) continue;
        const condition = liveAttribute(attrs[key], `value ${key}`);
        if (typeof condition === 'string') { toneError = true; if (isVisible(node)) report({ message: condition, severity: 'error' }, at(node)); continue; }
        if (!isVisible(node)) continue;
        const r = condition.evaluate();
        if (r.kind === 'error') { toneError = true; report({ message: `value ${key}: ${r.message}`, severity: 'error' }, at(node)); }
        else holds[key] = r.value !== 0;
      }
      const tone = toneError ? undefined : holds.bad ? 'bad' : holds.good ? 'good' : undefined;
      node.data = {
        hName: 'output',
        hProperties: {
          className: ['active-value', ...(result.kind === 'error' ? ['active-error'] : []), ...(result.kind === 'error' && result.message === STRING_OUTPUT_LIMIT ? ['active-text-limit'] : []), ...(tone && result.kind !== 'error' && result.kind !== 'none' ? [`active-tone-${tone}`] : [])],
          ...(result.kind === 'string' ? { dir: 'auto' } : {}),
          dataActiveValue: expr, ...(attrs.format ? { dataActiveFormat: attrs.format } : {}),
          ...(units?.prefix !== undefined ? { dataActiveValuePrefix: units.prefix } : {}), ...(units?.suffix !== undefined ? { dataActiveValueSuffix: units.suffix } : {}),
          ...(attrs.good?.trim() ? { dataActiveGood: attrs.good.trim() } : {}), ...(attrs.bad?.trim() ? { dataActiveBad: attrs.bad.trim() } : {}),
          ariaLive: 'polite',
        },
        hChildren: [{ type: 'text', value: isVisible(node) ? show(result, format as Format, units) : '' }],
      };
    }

    function show(result: ScalarResult, format: Format, units?: CellUnits): string {
      return result.kind === 'none' ? MISSING_TEXT : result.kind === 'string' ? result.value : result.kind === 'value' ? cellText(result.value, format, options.locale, units) : `⚠ ${result.message}`;
    }

    function container(node: ContainerDirective): void {
      const first = node.children[0];
      let title: Paragraph['children'] | undefined;
      if (first?.type === 'paragraph' && first.data && (first.data as { directiveLabel?: boolean }).directiveLabel) {
        // Keep original phrasing nodes/positions so math and live bindings use the
        // ordinary traversal and retain their enclosing when visibility checks.
        title = first.children;
        node.children.shift();
      }
      if (node.name === 'details') {
        node.children.unshift({ type: 'paragraph', data: { hName: 'summary' }, children: title ?? [{ type: 'text', value: 'Details' }] });
        node.data = { hName: 'details' };
        return;
      }
      node.children.unshift({ type: 'paragraph', data: { hProperties: { className: ['callout-title'] } }, children: title ?? [{ type: 'text', value: CALLOUTS[node.name]! }] });
      node.data = { hName: 'aside', hProperties: { className: ['callout', `callout-${node.name}`], role: 'note' } };
    }

    function math(node: Math | InlineMath): void {
      // `$$…$$` written inside a line is inline math to remark-math, but authors mean display math.
      const start = node.position?.start.offset;
      const display = node.type === 'math' || (start !== undefined && String(file.value).startsWith('$$', start));
      const scan = scanPlaceholders(node.value);
      if (scan.unclosed !== undefined && isVisible(node)) report({ message: `unclosed {{ in math (at character ${scan.unclosed + 1} of the formula)`, severity: 'error' }, at(node));
      const exprs = scan.matches.map(m => m.source.trim());
      const results: NumberResult[] = exprs.map((e, index) => {
        const binding = numericBinding(e);
        const c = session.compile(binding.expression, 'math', undefined, SHOWS_MISSING);
        const r: NumberResult = isVisible(node) ? c.evaluate() : { kind: 'value', value: 0 };
        // The formula only shows a red "?", so the author needs the reason: a compile or an evaluation error.
        const problem = binding.problem ?? c.diagnostics[0]?.message ?? (r.kind === 'error' ? r.message : undefined);
        if (problem && isVisible(node)) report({ message: `in {{${e}}}: ${problem}${c.diagnostics.length ? blockSpaceHint(node.value, scan.matches[index]!) : ''}`, severity: 'error' }, at(node));
        return r;
      });
      const tex = substitute(node.value, results, options.locale);
      // KaTeX shows only a red formula; the author also gets the reason and the place (#243). A value
      // can add a few levels (a negative number before ^ is wrapped in \left(…\right)), so also warn
      // when the formula fits now but would not for the deepest substitution.
      // A macro could build nesting or work the source doesn't show, so it is refused (#250).
      const macro = texMacro(tex);
      const logging = texLogging(tex);
      if (isVisible(node) && macro !== undefined) report({ message: texMacroMessage(macro), severity: 'error' }, at(node));
      else if (isVisible(node) && logging !== undefined) report({ message: texLoggingMessage(logging), severity: 'error' }, at(node));
      else if (isVisible(node) && texDepth(tex) > MAX_TEX_DEPTH) report({ message: TEX_TOO_DEEP, severity: 'error' }, at(node));
      else if (isVisible(node) && results.length && texDepth(substitute(node.value, results.map(() => ({ kind: 'value', value: DEEPEST_TEX_VALUE })), options.locale)) > MAX_TEX_DEPTH) {
        report({ message: TEX_MAY_BE_TOO_DEEP, severity: 'warning' }, at(node));
      }
      node.data = {
        hName: node.type === 'math' ? 'div' : 'span',
        hProperties: { className: ['active-math', display ? 'active-math-display' : 'active-math-inline'], dataActiveTex: node.value, ...(display ? { dataActiveDisplay: 'true' } : {}) },
        hChildren: [{ type: 'text', value: tex }],
      };
    }
  };
}

/** Whether value = base + k·step for a whole k (within floating-point noise). */
/**
 * Says why an explicit step misses the starting value and how to fix it: the step counts from the range's start,
 * so show that sequence and the nearest starts that would reach the value.
 */
function offStepMessage(name: string, value: number, base: number, step: number): string {
  const tidy = (n: number) => Number(n.toPrecision(15));
  const sequence = [0, 1, 2].map(k => tidy(base + k * step)).join(', ');
  // The starts nearest to the current one that the value is a whole number of steps from: one just above, one just below.
  const above = value - Math.floor((value - base) / step) * step;
  // Round away float noise only when the rounded start still reaches the value; suggest only starts that do.
  const start = (raw: number) => (onStep(value, tidy(raw), step) ? tidy(raw) : raw);
  const starts = [start(above - step), start(above)].filter(s => s <= value && (base < 0 || s >= 0) && onStep(value, s, step));
  const fix = starts.length ? `start the range at ${starts.join(' or ')}, or ` : '';
  return `${name} starts at ${value}, but step ${step} counts from ${base} (${sequence}, …) and never reaches it: ${fix}use a step that does`;
}

function onStep(value: number, base: number, step: number): boolean {
  const k = (value - base) / step;
  return Math.abs(k - Math.round(k)) < 1e-9;
}

/** A slider step that gives about 100 positions, rounded to 1, 2 or 5 × 10^k. */
function sliderStep(min: number, max: number): number {
  const raw = (max - min) / 100;
  if (!(raw > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return Number(((m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p).toPrecision(12));
}

/**
 * The directive label exactly as written. The label is parsed as Markdown, so `:value[2*3*4]` has an
 * emphasis child; flattening it to text would drop the operators. Use the source between the children.
 */
function labelSource(node: ControlDirective | Paragraph, file: VFile): string {
  const first = node.children[0]?.position?.start.offset;
  const last = node.children[node.children.length - 1]?.position?.end.offset;
  if (first === undefined || last === undefined) return toString(node);
  const source = String(file.value).slice(first, last);
  // In a table cell GFM reads `\|` as a pipe wherever it stands, but the source still has the backslash (#605).
  return cellDirectives.has(node) ? source.replace(/\\([\\|])/g, (pair, next: string) => (next === '|' ? '|' : pair)) : source;
}

/**
 * The text directives inside GFM table cells (#605). A cell can't hold a bare `|`, so `{{x \| fmt}}` in a
 * directive label there is written with an escaped pipe; outside a cell `\|` keeps its meaning. Keyed by
 * node, so documents never share an entry.
 */
const cellDirectives = new WeakSet<object>();
function markCellDirectives(parent: Parent, inCell = false): void {
  for (const node of parent.children) {
    if (inCell && node.type === 'textDirective') cellDirectives.add(node);
    if ('children' in node) markCellDirectives(node as Parent, inCell || node.type === 'tableCell');
  }
}

/** Text directive names the compiler gives meaning to; any other ":name" is literal text. */
const KNOWN_TEXT_DIRECTIVES = new Set(['input', 'edit', 'slider', 'checkbox', 'value', 'mark', 'answer', 'meter']);

/**
 * Find the first active binding that would be flattened rather than rendered in a label. A chart label
 * (`liveValues`) renders :value (#240), so only controls are left.
 */
function nestedLabelControl(node: Parent, liveValues = false): TextDirective | undefined {
  for (const child of node.children) {
    // Unknown directives are preserved as one literal source string by labelText.
    if (child.type === 'textDirective' && !KNOWN_TEXT_DIRECTIVES.has(child.name)) continue;
    if (child.type === 'textDirective' && liveValues && child.name === 'value') continue;
    if (child.type === 'textDirective' && ['value', 'input', 'edit', 'slider', 'checkbox', 'meter'].includes(child.name)) return child;
    if ('children' in child) {
      const nested = nestedLabelControl(child, liveValues);
      if (nested) return nested;
    }
  }
}

/** A deep copy of label markup, for a label shown in two places (#240). */
function cloneContent(content: readonly ElementContent[]): ElementContent[] {
  return content.map(c => (c.type === 'element' ? { ...c, properties: { ...c.properties }, children: cloneContent(c.children) } : { ...c }));
}

/** The :value directives of a label, in order (#240); unknown directives are literal text, so not searched. */
function labelValues(node: Parent, found: TextDirective[]): void {
  for (const child of node.children) {
    if (child.type === 'textDirective' && !KNOWN_TEXT_DIRECTIVES.has(child.name)) continue;
    if (child.type === 'textDirective' && child.name === 'value') { found.push(child); continue; }
    if ('children' in child) labelValues(child, found);
  }
}

/**
 * A label flattened to plain text, like `toString`, except that an unknown text directive keeps its
 * source: Markdown reads the ":1" in "3:1" or the ":10" in "16:10" as a directive named "1" or "10".
 */
function labelText(node: RootContent, file: VFile): string {
  if (node.type === 'textDirective' && !KNOWN_TEXT_DIRECTIVES.has(node.name)) return sourceOf(node, file);
  if ('value' in node && typeof node.value === 'string') return node.value;
  if (node.type === 'image' || node.type === 'imageReference') return node.alt ?? '';
  return 'children' in node ? node.children.map(child => labelText(child as RootContent, file)).join('') : '';
}

function sourceOf(node: Directive, file: VFile): string {
  const start = node.position?.start.offset, end = node.position?.end.offset;
  if (start !== undefined && end !== undefined) return String(file.value).slice(start, end);
  return `:${node.name}${toString(node) ? `[${toString(node)}]` : ''}`;
}

const isStandaloneControl = (node: RootContent): boolean => {
  const data = (node as { data?: { hName?: string; hProperties?: { className?: unknown } } }).data;
  const className = data?.hProperties?.className;
  return (data?.hName === 'p' || data?.hName === 'label') && Array.isArray(className) && className.includes('active-control');
};

/**
 * Wrap each run of two or more consecutive standalone controls (::edit, ::slider, :::select) in
 * <div class="active-control-group">; style.css aligns a group's labels and boxes in columns (#189).
 */
function groupControls(parent: Parent): void {
  for (let i = 0; i < parent.children.length; i++) {
    const node = parent.children[i]!;
    if (!isStandaloneControl(node)) {
      if ('children' in node) groupControls(node as Parent);
      continue;
    }
    let end = i + 1;
    while (end < parent.children.length && isStandaloneControl(parent.children[end]!)) end++;
    if (end - i < 2) continue;
    const run = parent.children.slice(i, end);
    const group = { type: 'containerDirective', name: 'active-control-group', attributes: {}, children: run,
      data: { hName: 'div', hProperties: { className: ['active-control-group'] } } } as unknown as RootContent;
    parent.children.splice(i, end - i, group as never);
  }
}

/** Bound the metadata to the same input budget that the browser checks independently. */
function markHighlightCode(tree: Root, viewport: boolean): void {
  let count = 0, total = 0;
  const maxBlocks = viewport ? VIEWPORT_HIGHLIGHT_LIMITS.markers : CODE_HIGHLIGHT_LIMITS.blocks;
  const maxBytes = viewport ? VIEWPORT_HIGHLIGHT_LIMITS.markerBytes : CODE_HIGHLIGHT_LIMITS.aggregate;
  walk(tree, node => {
    if (node.type !== 'code' || count >= maxBlocks ||
      (node.lang !== 'python' && node.lang !== 'py') || node.meta || !node.position ||
      !node.value || node.value.length >= CODE_HIGHLIGHT_LIMITS.bytes ||
      node.data?.hName || node.data?.hChildren) return undefined;
    // mdast-util-to-hast supplies exactly this final newline for a nonempty code block.
    const bytes = highlightBytes(node.value + '\n');
    if (bytes === undefined || total + bytes > maxBytes) return undefined;
    total += bytes;
    count++;
    const data = node.data ??= {};
    data.hProperties = { ...data.hProperties, dataActiveHighlight: 'python' };
    return undefined;
  });
}

/** Depth-first walk over mdast parents; the visitor may splice and return the next index. */
function walk(tree: Root, visit: (node: RootContent, parent: Parent, index: number) => number | undefined): void {
  const go = (parent: Parent): void => {
    for (let i = 0; i < parent.children.length;) {
      const node = parent.children[i]!;
      const next = visit(node, parent, i);
      if (next !== undefined) { i = next; continue; }
      if ('children' in node) go(node as Parent);
      i++;
    }
  };
  go(tree);
}
