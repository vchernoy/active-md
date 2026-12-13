import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

// #86: array inputs in rendered documents, before any checkbox control exists.
const calc = '```calc\ninput extras = [20, 10] in 0..100\ntotal = 50 + sum(extras)\n```\n\n';

it('renders formulas over an array input with its canonical default', () => {
  const result = renderActive(calc + 'Total :value[total]; count :value[len(extras)]; insured :value[sum(for x in extras do x == 10)]\n\n:::when[len(extras) >= 2]\nTwo or more\n:::\n');
  expect(result.messages).toEqual([]);
  expect([...result.html.matchAll(/<output[^>]*>([^<]*)<\/output>/g)].map(m => m[1])).toEqual(['80', '2', '1']);
  expect(result.html).toContain('Two or more');
});

it.each([
  [':value[extras]', '"extras" is an array'],
  [':edit{input=extras}', '"extras" is an array input; this control edits one number'],
  [':slider{input=extras}', '"extras" is an array input; this control edits one number'],
  [':::radio[Extras]{input=extras}\n::option[A]{value=10}\n:::', '"extras" is an array input; a radio edits one number'],
  [':::select[Extras]{input=extras}\n::option[A]{value=10}\n:::', '"extras" is an array input; a select edits one number'],
  [':edit[Count {{len(extras)}}]{input=other}', 'interpolation depends on a Calc input'],
])('reports %j with a position', (markdown, message) => {
  const source = calc.replace('```\n', 'input other = 1\n```\n') + markdown + '\n';
  const messages = renderActive(source).messages;
  expect(messages).toEqual([expect.objectContaining({ line: 7, message: expect.stringContaining(message) })]);
});

it('refuses quiz answers and conditions that read an array input', () => {
  const quiz = ':::question{type=number}\nHow many?\n\n:answer[len(extras)]\n:::\n\n::quiz-submit[Check]\n';
  const answer = renderActive(calc + quiz, { quizManifest: true });
  expect(answer.messages.map(m => [m.line, m.message])).toEqual([[9, 'quiz answer: quizzes can\'t read the array input "extras" yet']]);
  expect(answer.quiz).toBeUndefined();
  const condition = renderActive(calc + '::::when[total > 60]\n' + quiz.replace('len(extras)', '1') + '::::\n', { quizManifest: true });
  expect(condition.messages.map(m => m.message)).toEqual(['quiz condition: quizzes can\'t read the array input "extras" yet']);
});
