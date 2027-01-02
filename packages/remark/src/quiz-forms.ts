import type { Root } from 'mdast';

/** A node as the checks of quizzes read it: any node of the document, a directive or not. */
export type QuizNode = { type: string; name?: string; attributes?: Record<string, string | null | undefined> | null | undefined; position?: Root['position']; children?: readonly QuizNode[] };
/** Reports a problem at the node that has it. */
export type QuizFail = (node: QuizNode, message: string) => void;

export type QuizDirectiveName = 'question' | 'quiz-submit' | 'answer' | 'choice';

const DIRECTIVES = new Set(['textDirective', 'leafDirective', 'containerDirective']);
/** The one form of each quiz directive. A map, because a directive in a document can have the name of an object's property. */
const FORMS: ReadonlyMap<string | undefined, { name: QuizDirectiveName; type: string; problem: string }> = new Map([
  ['question', { name: 'question', type: 'containerDirective', problem: 'quiz question must use a :::question container' }],
  ['quiz-submit', { name: 'quiz-submit', type: 'leafDirective', problem: 'quiz-submit must use a ::quiz-submit leaf directive' }],
  ['answer', { name: 'answer', type: 'textDirective', problem: 'quiz answer must use a :answer text directive' }],
  ['choice', { name: 'choice', type: 'leafDirective', problem: 'quiz choice must use a ::choice leaf directive' }],
]);

/** Which quiz directive a node is, if any. `problem`: it has the wrong number of colons. */
export function quizDirective(node: QuizNode): { name: QuizDirectiveName; problem: string | undefined } | undefined {
  const form = DIRECTIVES.has(node.type) ? FORMS.get(node.name) : undefined;
  return form && { name: form.name, problem: node.type === form.type ? undefined : form.problem };
}
