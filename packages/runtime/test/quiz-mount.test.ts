// @vitest-environment jsdom
import { createSession, parse } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { expect, it, vi } from 'vitest';
import { mountQuizGroup } from '../src/quiz-group.js';
import { planQuizzes } from '../src/quiz-plan.js';
import { mountQuizzes } from '../src/quiz-ui.js';

/** One numeric question, planned but not mounted, and a host that reports to spies. */
function setup() {
  const rendered = renderActive(':::question{type=number}\nTwo plus two?\n\n:answer[4]\n:::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  const root = document.createElement('div');
  root.innerHTML = rendered.html;
  const program = parse([]), session = createSession(program);
  const unsubscribe = vi.fn();
  const host = {
    program, calc: [], limits: undefined, source: undefined, onAttempt: undefined, onState: vi.fn(),
    session: { ...session, subscribe: () => unsubscribe }, scope: () => new Set<string>(),
  };
  const plan = () => planQuizzes(root, rendered.quiz, session);
  const field = root.querySelector<HTMLInputElement>('input[data-active-answer]')!;
  const button = root.querySelector<HTMLButtonElement>('[data-active-quiz-group] button')!;
  const status = root.querySelector('.active-quiz-status')!;
  return { root, host, unsubscribe, plan, field, button, status };
}

it('a group reports nothing after it is destroyed', () => {
  const { host, plan, field, button } = setup();
  const changed = vi.fn();
  const group = mountQuizGroup(plan().groups[0]!, plan().manifest, host, changed)!;
  button.click();
  field.dispatchEvent(new Event('input'));
  expect(changed).toHaveBeenCalledTimes(2);
  group.destroy();
  field.dispatchEvent(new Event('input'));
  button.click();
  expect(changed).toHaveBeenCalledTimes(2);
});

it('destroying twice leaves a later mount of the same DOM alone', () => {
  const { root, host, unsubscribe, plan, field, button, status } = setup();
  const first = mountQuizzes(plan(), host);
  first.destroy();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  mountQuizzes(plan(), host);
  button.click();
  field.value = '4';
  button.click();
  first.destroy();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect([status.textContent, root.querySelector('.active-question-feedback')?.textContent]).toEqual(['Score: 1 of 1', 'Correct (1 of 1)']);
});

it('marks an answer that is not a number until a corrected one is checked', () => {
  const { host, plan, field, button, status } = setup();
  mountQuizzes(plan(), host);
  button.click();
  field.value = 'four';
  button.click();
  expect([field.getAttribute('aria-invalid'), status.textContent]).toEqual(['true', 'Enter a number for each numeric answer, or leave it empty.']);
  field.value = '4';
  button.click();
  expect([field.getAttribute('aria-invalid'), status.textContent]).toEqual([null, 'Score: 1 of 1']);
});
