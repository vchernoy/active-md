import { scoreQuizGroup } from '@vchernoy/calc';
import type { ReportFn, Session } from './directive-context.js';
import type { QuizInputProblem } from './quiz-inputs.js';
import type { QuizManifest, QuizSource, captureQuizManifest } from './quiz-manifest.js';

export type QuizPublishContext = {
  session: Session;
  inputProblem: QuizInputProblem;
  /** True if the document has an error so far, from any plugin. */
  hasErrors: () => boolean;
  report: ReportFn;
};

/**
 * The quiz to give to the host, or undefined if the document has an error: a quiz with a mistake must not be graded.
 * It makes the checks that need the whole quiz, and only for a document that has no error before them.
 */
export function publishQuiz(quiz: ReturnType<typeof captureQuizManifest>, { session, inputProblem, hasErrors, report }: QuizPublishContext): QuizManifest | undefined {
  if (hasErrors()) return undefined;
  if ('problem' in quiz) {
    report({ message: quiz.problem, severity: 'error' }, quiz.source);
    return undefined;
  }
  const { manifest } = quiz;
  // Groups can share a condition; its first place stands for all.
  const conditions = new Map<string, QuizSource>();
  for (const { expression, source } of manifest.groups.flatMap(group => group.conditions)) {
    if (!conditions.has(expression)) conditions.set(expression, source);
  }
  for (const [expression, source] of conditions) {
    const compiled = session.compile(expression, 'quiz-condition');
    for (const diagnostic of compiled.diagnostics) {
      report({ message: `quiz condition: ${diagnostic.message}`, severity: diagnostic.severity }, source);
    }
    const problem = inputProblem(compiled.deps);
    if (problem) report({ message: `quiz condition: ${problem}`, severity: 'error' }, source);
  }
  for (const group of manifest.groups) {
    if (scoreQuizGroup(group.questions.map(question => ({ correct: false, points: question.points }))).kind === 'invalid') {
      report({ message: 'quiz group point totals must remain finite', severity: 'error' }, group.source);
    }
  }
  return hasErrors() ? undefined : manifest;
}
