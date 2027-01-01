import { shuffleChoiceIds } from '@vchernoy/calc';
import type { PlannedGroup } from './quiz-plan.js';

/**
 * Choice shuffles use high counters to avoid overlapping typical low author counters.
 * These counters are also valid for `rand` and `randInt`.
 */
const SHUFFLE_DRAW_BASE = 0x40000000;
const SHUFFLE_DRAW_STRIDE = 4096;

/** The order a group's choices are shown in. */
export type ChoiceOrder = {
  /**
   * Show each choice question's options in an order derived from the snapshot's seed (reproducible, keyed by choice
   * identity, so grading is unaffected). Labels move between their authored slots, preserving any prose between choices.
   */
  shuffle(seed: number): void;
  /** Put the choices back in their authored order, and forget their slots. */
  restore(): void;
};

export function createChoiceOrder({ group, questions, choices }: Pick<PlannedGroup, 'group' | 'questions' | 'choices'>): ChoiceOrder {
  const choiceEls = (id: string) => choices.get(id) ?? [];
  /** Where each question's labels stood, in document order. */
  const slots = group.questions.map((question, index) => {
    if (question.type === 'number') return [];
    const labels = choiceEls(question.id).map(input => input.closest('label'));
    return [...questions[index]!.querySelectorAll('label')].filter(label => labels.includes(label)).map(label => {
      const marker = label.ownerDocument.createComment(' active-quiz-choice ');
      label.before(marker);
      return { marker, label };
    });
  });
  /** Put a choice question's labels in `ids` order, one per original slot (#309). */
  const place = (index: number, ids: readonly string[]): void => {
    const question = group.questions[index]!;
    const labels = ids.map(id => choiceEls(question.id).find(el => el.value === id)?.closest('label') ?? undefined);
    if (labels.some(label => !label) || labels.length !== slots[index]!.length) return;
    slots[index]!.forEach(({ marker }, i) => marker.after(labels[i]!));
  };
  return {
    shuffle: seed => group.questions.forEach((question, index) => {
      if (question.type === 'number' || question.choices.length < 2) return;
      const shuffled = shuffleChoiceIds(question.choices.map(choice => choice.id), seed, SHUFFLE_DRAW_BASE + index * SHUFFLE_DRAW_STRIDE);
      if (shuffled.kind === 'shuffled') place(index, shuffled.ids);
    }),
    restore: () => {
      for (const question of slots) for (const { marker, label } of question) {
        marker.after(label);
        marker.remove();
      }
    },
  };
}
