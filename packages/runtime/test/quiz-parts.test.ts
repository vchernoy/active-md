// @vitest-environment jsdom
import { createSession, parse } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { createQuizAnswers } from '../src/quiz-answers.js';
import { createChoiceOrder } from '../src/quiz-choice-order.js';
import { createQuizFeedback } from '../src/quiz-feedback.js';
import { createQuizLayout } from '../src/quiz-layout.js';
import { planQuizzes } from '../src/quiz-plan.js';

const SOURCE = ':::question{type=number}\nTwo plus two?\n\n:answer[4]\n:::\n\n' +
  ':::question{type=multiple}\nEven?\n\n::choice[One]\n::choice[Two]{correct}\n::choice[Three]\n::choice[Four]{correct}\n:::\n\n' +
  '::quiz-submit[Check]{start="Begin" retake="Again"}\n';

/** The parts of one planned group, without a mounted quiz around them. */
function setup(source = SOURCE) {
  const rendered = renderActive(source, { quizManifest: true });
  const doc = document.createElement('div');
  doc.innerHTML = rendered.html;
  const planned = planQuizzes(doc, rendered.quiz, createSession(parse([]))).groups[0]!;
  const [number, multiple] = planned.group.questions.map(question => question.id) as [string, string];
  const labels = () => [...planned.questions[1]!.querySelectorAll('label')].map(label => label.textContent?.trim());
  return { doc, planned, number, multiple, labels };
}

it('reads, saves, locks and clears answers', () => {
  const { planned, number, multiple } = setup();
  const answers = createQuizAnswers(planned);
  const field = planned.answers.get(number)!;
  const ids = planned.choices.get(multiple)!.map(el => el.value);
  expect(answers.read()).toEqual({ responses: new Map() });

  answers.write(new Map([[number, { text: ' 4 ' }], [multiple, { choices: [ids[3]!, ids[1]!] }]]));
  expect(answers.read()).toEqual({ responses: new Map<string, unknown>([[number, 4], [multiple, [ids[1], ids[3]]]]) });
  expect(answers.capture()).toEqual([{ questionId: number, type: 'number', text: ' 4 ' }, { questionId: multiple, type: 'multiple', choices: [ids[1], ids[3]] }]);

  field.value = 'four';
  expect(answers.read()).toEqual({ problem: field });
  field.value = '  ';
  expect(answers.read()).toEqual({ responses: new Map([[multiple, [ids[1], ids[3]]]]) });
  answers.lock();
  expect(answers.controls().every(control => control.disabled)).toBe(true);
  answers.clear();
  expect(answers.controls().some(control => control.disabled || control.checked)).toBe(false);
  expect(field.value).toBe('');
});

it('shuffles choices by the seed alone and puts them back', () => {
  const { doc, planned, labels } = setup();
  const html = doc.innerHTML, authored = labels();
  const order = createChoiceOrder(planned);
  const shown = Array.from({ length: 8 }, (_, seed) => { order.shuffle(seed); return labels().join(); });
  expect(new Set(shown).size).toBeGreaterThan(1);
  for (const text of shown) expect(text.split(',').sort()).toEqual([...authored].sort());
  order.shuffle(3);
  expect(labels().join()).toBe(shown[3]);
  order.restore();
  expect(doc.innerHTML).toBe(html);
});

it('shuffles each question on its own', () => {
  const question = ':::question{type=single}\nPick.\n\n::choice[A]{correct}\n::choice[B]\n::choice[C]\n::choice[D]\n:::\n\n';
  const { planned } = setup(question + question + '::quiz-submit[Check]\n');
  const order = createChoiceOrder(planned);
  const shown = () => planned.questions.map(el => [...el.querySelectorAll('label')].map(label => label.textContent?.trim()).join());
  const same = Array.from({ length: 8 }, (_, seed) => { order.shuffle(seed); const [a, b] = shown(); return a === b; });
  expect(same).toContain(false);
});

it('gives each question a verdict and takes all of them away', () => {
  const { doc, planned, number, multiple } = setup();
  const feedback = createQuizFeedback(planned);
  const html = doc.innerHTML;
  feedback.show({ kind: 'checked', groupId: planned.group.id, earned: 1, max: 2, results: [
    { questionId: number, correct: false, points: 1, earned: 0 }, { questionId: multiple, correct: true, points: 1, earned: 1 }] });
  expect(planned.questions.map(el => el.querySelector('.active-question-feedback')?.textContent)).toEqual(['Not correct (0 of 1)', 'Correct (1 of 1)']);
  expect(planned.answers.get(number)!.getAttribute('aria-invalid')).toBe('true');
  expect(planned.choices.get(multiple)!.some(el => el.hasAttribute('aria-invalid'))).toBe(false);
  expect(planned.status.textContent).toBe('Score: 1 of 2');
  feedback.clear();
  planned.status.textContent = '';
  // Removing a class leaves an empty attribute behind on an element that had none.
  expect(doc.innerHTML.replaceAll(' class=""', '')).toBe(html.replaceAll(' class=""', ''));
});

it('marks a wrong number, not a right one', () => {
  const { planned, number } = setup();
  const feedback = createQuizFeedback(planned);
  const marked = (correct: boolean) => {
    feedback.clear();
    feedback.show({ kind: 'checked', groupId: planned.group.id, earned: 0, max: 1, results: [{ questionId: number, correct, points: 1, earned: correct ? 1 : 0 }] });
    return planned.answers.get(number)!.hasAttribute('aria-invalid');
  };
  expect([marked(false), marked(true)]).toEqual([true, false]);
});

it('moves the button between the intro and its authored place', () => {
  const { doc, planned } = setup();
  const place = () => [...doc.querySelectorAll('.active-quiz-intro, [data-active-question], [data-active-quiz-group]')]
    .filter(el => !(el as HTMLElement).hidden).map(el => el.className.split(' ')[0]);
  const { submit, button, questions } = planned;
  const before = submit.previousElementSibling;
  const layout = createQuizLayout(planned);
  layout.showIdle();
  expect([button.textContent, questions.every(el => el.hidden), submit.previousElementSibling?.className]).toEqual(['Begin', true, 'active-quiz-intro']);
  expect(place()).toHaveLength(2);
  layout.showQuestions();
  expect([button.textContent, questions.some(el => el.hidden), submit.previousElementSibling]).toEqual(['Check', false, before]);
  layout.offerRetake();
  expect(button.textContent).toBe('Again');
  const note = doc.querySelector<HTMLElement>('.active-quiz-note')!;
  layout.setStale(true);
  expect([note.hidden, note.textContent]).toEqual([false, expect.stringContaining('Retake')]);
  layout.setStale(false);
  expect(note.hidden).toBe(true);
  layout.showIdle();
  layout.destroy();
  expect([submit.previousElementSibling, doc.querySelector('.active-quiz-intro, .active-quiz-note')]).toEqual([before, null]);
});
