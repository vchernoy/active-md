import { structuredInputsRead, type CompiledExpression, type Session } from '@vchernoy/calc';
import type { QuizManifest, QuizSource } from '@vchernoy/remark-active';
import { inspectQuizManifest } from './quiz-manifest.js';

export type QuizCompilation = {
  kind: 'compiled';
  manifest: QuizManifest;
  /** Group IDs map to outer-to-inner conditions; no condition is evaluated here. */
  conditions: ReadonlyMap<string, readonly CompiledExpression[]>;
  /** Numeric question IDs only. Expressions remain bound to the supplied session. */
  answers: ReadonlyMap<string, CompiledExpression>;
} | {
  kind: 'invalid';
  reason: 'malformed' | 'version' | 'too-large' | 'program' | 'seed' | 'expression';
  groupId?: string;
  questionId?: string;
  source?: QuizSource;
  message?: string;
};

/** A quiz snapshot holds numeric inputs only (#86): a group reading a structured input stays inert. */
const inputMessage = (session: Session, name: string): string => `quizzes can't read the ${session.program.records?.has(name) ? 'record' : 'array'} input "${name}" yet`;

/**
 * Prepare unknown metadata against a trusted calc Session, without evaluating or changing inputs.
 * With `onlyGroup`, the whole manifest is still validated but only that group's expressions are compiled
 * (each mounted quiz group binds its expressions to its own snapshot session, #301).
 */
export function compileQuizManifest(value: unknown, session: Session, onlyGroup?: string): QuizCompilation {
  const checked = inspectQuizManifest(value);
  if (checked.kind === 'invalid') return checked;
  if (session.program.diagnostics.some(diagnostic => diagnostic.severity === 'error')) return { kind: 'invalid', reason: 'program' };
  const inputs = new Set(session.program.inputs.map(input => input.name));
  const cache = new Map<string, CompiledExpression>();
  const compile = (text: string): CompiledExpression => {
    let expression = cache.get(text);
    if (!expression) { expression = session.compile(text, 'quiz'); cache.set(text, expression); }
    return expression;
  };
  const conditions = new Map<string, CompiledExpression[]>();
  const answers = new Map<string, CompiledExpression>();
  for (const group of checked.manifest.groups) {
    if (group.seed !== undefined && !inputs.has(group.seed)) return { kind: 'invalid', reason: 'seed', groupId: group.id, source: group.source };
    if (onlyGroup !== undefined && group.id !== onlyGroup) continue;
    const compiledConditions: CompiledExpression[] = [];
    for (const condition of group.conditions) {
      const expression = compile(condition.expression);
      const diagnostic = expression.diagnostics.find(diagnostic => diagnostic.severity === 'error');
      if (diagnostic) return { kind: 'invalid', reason: 'expression', groupId: group.id, source: condition.source, message: diagnostic.message };
      const input = structuredInputsRead(session.program, expression.deps)[0];
      if (input !== undefined) return { kind: 'invalid', reason: 'expression', groupId: group.id, source: condition.source, message: inputMessage(session, input) };
      compiledConditions.push(expression);
    }
    conditions.set(group.id, compiledConditions);
    for (const question of group.questions) {
      if (question.type !== 'number') continue;
      const expression = compile(question.expected);
      const diagnostic = expression.diagnostics.find(diagnostic => diagnostic.severity === 'error');
      if (diagnostic) return { kind: 'invalid', reason: 'expression', groupId: group.id, questionId: question.id, source: question.source, message: diagnostic.message };
      const input = structuredInputsRead(session.program, expression.deps)[0];
      if (input !== undefined) return { kind: 'invalid', reason: 'expression', groupId: group.id, questionId: question.id, source: question.source, message: inputMessage(session, input) };
      answers.set(question.id, expression);
    }
  }
  return { kind: 'compiled', manifest: checked.manifest, conditions, answers };
}
