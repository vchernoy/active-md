import { DEFAULT_LIMITS } from '@vchernoy/calc';
import type { QuizManifest } from './quiz-manifest-types.js';

/** What the quiz of one document may use up. Each operation throws once there is too much: a part of a quiz is of no use. */
export type QuizBudget = {
  /** Counts a question, and gives its number. */
  question(): number;
  choice(): void;
  /** Counts a text that goes into the manifest, and gives it back. */
  text(value: string): string;
  /** Checks the size of everything together. */
  whole(manifest: QuizManifest): void;
};

export function createQuizBudget(): QuizBudget {
  let questions = 0, choices = 0, chars = 0;
  const { maxDefinitions, maxSourceLength } = DEFAULT_LIMITS;
  return {
    question() {
      if (++questions > maxDefinitions) throw new Error('quiz manifest exceeds the question limit');
      return questions;
    },
    choice() {
      if (++choices > maxDefinitions) throw new Error('quiz manifest exceeds the choice limit');
    },
    text(value) {
      chars += value.length;
      if (chars > maxSourceLength) throw new Error('quiz manifest exceeds the text budget');
      return value;
    },
    whole(manifest) {
      if (JSON.stringify(manifest).length > maxSourceLength) throw new Error('quiz manifest exceeds the serialized budget');
    },
  };
}
