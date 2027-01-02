/** What a host gets about the quiz of a document. It can be stored as JSON. */
export type QuizManifest = { version: 1; groups: QuizGroup[] };
export type QuizGroup = { id: string; source: QuizSource; conditions: QuizCondition[]; seed?: string; questions: QuizQuestion[] };
export type QuizQuestion = NumberQuestion | ChoiceQuestion;
type QuestionBase = { id: string; points: number; source: QuizSource };
export type NumberQuestion = QuestionBase & { type: 'number'; expected: string; tolerance: number; relative: boolean };
export type ChoiceQuestion = QuestionBase & { type: 'single' | 'multiple'; choices: QuizChoice[] };
export type QuizChoice = { id: string; labelSource: string; correct: boolean; source: QuizSource };
export type QuizCondition = { expression: string; source: QuizSource };
export type QuizSource = { line: number; column: number };

/** Which manifest entry a quiz directive node renders (renderer-internal; never serialized). */
export type QuizNodeTag =
  | { kind: 'question'; questionId: string; number: number; type: 'number' | 'single' | 'multiple' }
  | { kind: 'answer'; questionId: string }
  | { kind: 'choice'; questionId: string; choiceId: string; type: 'single' | 'multiple' }
  | { kind: 'submit'; groupId: string };
