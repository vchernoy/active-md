import type { Paragraph } from 'mdast';
import { MAX_WHEN_DEPTH } from './document-index.js';
import type { QuizNode } from './quiz-forms.js';
import type { QuizCondition, QuizSource } from './quiz-manifest-types.js';

/** A `:::when` block with its condition as written. `outer`: the one around it. */
export type QuizWhen = Readonly<QuizCondition> & { readonly outer: QuizWhen | undefined; readonly depth: number };

/** Goes into a block that is inside `outer`. `label`: gives the label of a node as written. */
export function enterWhen(node: QuizNode, source: QuizSource, outer: QuizWhen | undefined, label: (node: QuizNode) => string): QuizWhen {
  const depth = (outer?.depth ?? 0) + 1;
  // A deeper block is an error (document-index.ts), so no quiz comes of it. Retain nothing of it, however deep it goes.
  if (depth > MAX_WHEN_DEPTH) return { expression: '', source, outer: undefined, depth };
  const first = node.children?.[0];
  const labelled = first?.type === 'paragraph' && (first as Paragraph).data?.directiveLabel;
  return { expression: labelled ? label(first).trim() : '', source, outer, depth };
}

/** The conditions of a block and of those around it, the outermost first. Throws for a block that is too deep. */
export function conditionsOf(innermost: QuizWhen | undefined): QuizCondition[] {
  if (innermost && innermost.depth > MAX_WHEN_DEPTH) throw new Error('quiz manifest exceeds the condition depth limit');
  const conditions: QuizCondition[] = [];
  for (let block = innermost; block; block = block.outer) conditions.push({ expression: block.expression, source: block.source });
  return conditions.reverse();
}
