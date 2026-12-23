import type { QuizManifest } from './quiz-manifest.js';
import type { Program } from '@vchernoy/calc';
import rehypeSanitize from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { remarkActive, type ActiveOptions } from './plugin.js';
import { rehypeActiveImages, rehypeActiveKatex, rehypeActivePies, rehypeActiveWrap, type ImageOptions, type KatexOptions } from './rehype.js';
import { activeSchema, rehypeActiveFootnoteLinks } from './sanitize.js';
import { rehypeActiveHeadings } from './headings.js';

export { remarkActive, type ActiveData, type ActiveOptions, type CalcBlock } from './plugin.js';
export { rehypeActiveKatex, rehypeActivePies, rehypeActiveWrap, renderTex, type KatexOptions } from './rehype.js';
export type { QuizManifest, QuizGroup, QuizQuestion, QuizChoice, QuizCondition, QuizSource } from './quiz-manifest.js';
export { activeSchema } from './sanitize.js';
export { MAX_MARKDOWN_DEPTH } from './nesting.js';
export { MISSING_TEXT, MAX_SLICES, CHART_COLORS, PIE_LABELS, parseSliceColor, sliceColor, pieState, pieTexts, pieShapes, pieSvg, MAX_BARS, BAR_LABELS, barState, barTexts, barLayout, barSvg, BAR_DIRECTIONS, BAR_STACKS, STACK_LABELS, MAX_SEGMENTS, MAX_BAR_ITEMS, shownBy, barRect, zeroLine, stackSvg, shownBarLayout, stackState, stackLayout, stackTexts, type BarDirection, type BarStack, type StackLabels, type StackState, type StackPart, type StackLayout, type StackTexts, type PieLabels, type PieState, type PieShape, type PieText, type BarLabels, type BarState, type BarLayout, type NumberResult } from './chart.js';
export { MAX_FLOW_NODES, MAX_FLOW_EDGES, MAX_FLOW_LAYERS, MAX_FLOW_WIDTH, MAX_FLOW_LABEL, MAX_FLOW_PLACEHOLDERS, FLOW_ID, FLOW_SHAPES, FLOW_DIRECTIONS, flowLayout, flowPorts, flowMetrics, flowGeometry, flowSvg, flowEdgesAttribute, parseFlowEdges, parseFlowSize, isBackEdge, type FlowShape, type FlowDirection, type FlowCell, type FlowLayout, type FlowEdgeCells, type FlowEdgeShape, type FlowGeometry } from './flow.js';
export { mathBinding, formattedTexNumber, type MathBinding, placeholders, scanPlaceholders, type PlaceholderMatch, type PlaceholderScan, substitute, texNumber, katexSettings, MAX_TEX_DEPTH, renderKatex, texDepth, texMacro, TEX_MACRO_COMMANDS, PLACEHOLDER, type MathOutput } from './tex.js';

export type RenderOptions = ActiveOptions & KatexOptions & ImageOptions;

export type RenderMessage = { message: string; line?: number; column?: number; severity: 'error' | 'warning' };

export type RenderResult = {
  /** Sanitized HTML, complete with default values; pass its root element to the runtime to make it live. */
  html: string;
  program: Program | undefined;
  messages: RenderMessage[];
  /** Explicitly requested, bounded quiz metadata. Absent on rendering errors. */
  quiz?: QuizManifest;
};

/** The full untrusted-safe pipeline: Markdown (GFM, directives, math, calc) to sanitized HTML. */
export function createProcessor(options: RenderOptions = {}) {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDirective)
    .use(remarkMath)
    .use(remarkActive, options)
    .use(remarkRehype)
    .use(rehypeActiveWrap)
    .use(rehypeActiveImages, options)
    .use(rehypeActiveHeadings)
    .use(rehypeActiveFootnoteLinks)
    .use(rehypeSanitize, activeSchema)
    .use(rehypeActiveKatex, options)
    .use(rehypeActivePies)
    .use(rehypeStringify, { allowDangerousHtml: true });
}

/**
 * Render a document. Raw HTML in the Markdown is dropped, images become links (unless `images: 'load'`),
 * and output is sanitized before math is typeset.
 */
export function renderActive(markdown: string, options: RenderOptions = {}): RenderResult {
  const file = createProcessor(options).processSync(markdown);
  return {
    ...(file.data.active?.quiz && !file.messages.some(m => m.ruleId !== 'warning') ? { quiz: file.data.active.quiz } : {}),
    html: String(file),
    program: file.data.active?.program,
    messages: file.messages.map(m => ({
      message: m.reason,
      ...(m.line != null ? { line: m.line } : {}),
      ...(m.column != null ? { column: m.column } : {}),
      severity: m.ruleId === 'warning' ? 'warning' : 'error',
    })),
  };
}
