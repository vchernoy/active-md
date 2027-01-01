import type { TextDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import type { ReportFn, Session } from './directive-context.js';
import { at } from './document-report.js';
import { labelSource } from './plugin-helpers.js';
import type { QuizInputProblem } from './quiz-inputs.js';

export type QuizAnswerContext = { file: VFile; session: Session; inputProblem: QuizInputProblem; report: ReportFn };

/** Checks every :answer as written, also in branches that are hidden now. It doesn't grade anything. */
export function checkQuizAnswers(answers: readonly TextDirective[], { file, session, inputProblem, report }: QuizAnswerContext): void {
  for (const node of answers) {
    const fail = (message: string) => report({ message, severity: 'error' }, at(node));
    const { tolerance, relative } = node.attributes ?? {};
    if (tolerance !== undefined && (typeof tolerance !== 'string' || !tolerance.trim() ||
        !Number.isFinite(Number(tolerance)) || Number(tolerance) < 0)) {
      fail('quiz answer tolerance must be a finite nonnegative number');
    }
    if (relative !== undefined && relative !== null && relative !== '' && relative !== 'true' && relative !== 'false') {
      fail('quiz answer relative must be a boolean flag (true or false)');
    }
    const compiled = session.compile(labelSource(node, file).trim(), 'quiz-answer');
    for (const diagnostic of compiled.diagnostics) report({ message: `quiz answer: ${diagnostic.message}`, severity: diagnostic.severity }, at(node));
    const problem = inputProblem(compiled.deps);
    if (problem) fail(`quiz answer: ${problem}`);
  }
}
