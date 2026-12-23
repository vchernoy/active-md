// @vitest-environment jsdom
import { DEFAULT_LIMITS } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { afterEach, expect, it } from 'vitest';
import { mount } from '../src/index.js';

/** The page's step limit (#661) in the browser: the first pass, and each update after it, has its own. */
const FULL = '⚠ the page took too many steps (limit 5000)';
const limits = { ...DEFAULT_LIMITS, maxSteps: 2000, maxPageSteps: 5000 };
const calc = (n = 200) => `\`\`\`calc\ninput n = ${n} in 0..5000\ninput free = 1 in 0..100\nlight = free + 1\n\`\`\`\n\n:edit{input=n}\n:edit{input=free}\n\n`;
const many = Array.from({ length: 12 }, (_, i) => `:value[sum(range(1, n)) + sum(range(1, n)) + ${i}]\n\n`).join('');
const quiz = ':::question{type=number}\nQ?\n\n:answer[light]\n:::\n\n::quiz-submit[Check]\n\n';

function setup(md: string, initialInputs?: Map<string, number>) {
  const rendered = renderActive(md, { limits, quizManifest: true });
  const root = document.createElement('div');
  root.innerHTML = rendered.html;
  document.body.append(root);
  const live = mount(root, { limits, quiz: rendered.quiz, ...(initialInputs ? { initialInputs } : {}) });
  return { root, live, values: () => [...root.querySelectorAll('output')].map(o => o.textContent!) };
}
afterEach(() => { document.body.innerHTML = ''; });

it('a first pass over the page shows the values and errors of a render with the same inputs', () => {
  const page = many + ':value[light]\n';
  const { values } = setup(calc(3) + page, new Map([['n', 200]]));
  const rendered = document.createElement('div');
  rendered.innerHTML = renderActive(calc(200) + page, { limits }).html;
  const server = [...rendered.querySelectorAll('output')].map(o => o.textContent);
  const ok = values().findIndex(t => t === FULL);
  expect(ok).toBeGreaterThan(1);
  // Setting the inputs counts too, so the pass can end a value earlier than the render.
  expect(Math.abs(ok - server.indexOf(FULL))).toBeLessThan(2);
  expect(values().slice(0, ok)).toEqual(server.slice(0, ok));
  expect(values().slice(ok, -1).every(t => t === FULL)).toBe(true);
  expect(values().at(-1)).toBe('2');
});

it('an update that reaches few values works on a page past the limit', () => {
  const { live, values } = setup(calc() + many + ':value[sum(range(1, 300)) + light + n]\n\n:value[light * 2]\n');
  expect(values().at(-1)).toBe(FULL);
  live.session.set('free', 4);
  expect(values().at(-1)).toBe('10');
  expect(values().slice(0, 12).filter(t => t === FULL).length).toBeGreaterThan(0);
});

it('values recover when an input makes the whole page cheaper, and fail again when it does not', () => {
  const { live, values } = setup(calc() + many);
  expect(values().filter(t => t === FULL).length).toBeGreaterThan(5);
  live.session.set('n', 3);
  expect(values()).toEqual(Array.from({ length: 12 }, (_, i) => String(12 + i)));
  live.session.set('n', 200);
  expect(values().filter(t => t === FULL).length).toBeGreaterThan(5);
});

it('many updates in a row each have the whole limit', () => {
  const { live, values } = setup(calc(3) + many);
  for (let i = 0; i < 100; i++) live.session.set('n', 4 + i % 2);
  expect(values()).not.toContain(FULL);
});

it('a quiz on a page past the limit says that it cannot be checked, and one under it works', () => {
  const past = setup(calc(3) + many + quiz, new Map([['n', 200]]));
  expect(past.root.querySelector('.active-quiz-status')!.textContent).toBe('This quiz cannot be checked here.');
  const under = setup(calc(3) + many + quiz);
  const button = under.root.querySelector<HTMLButtonElement>('[data-active-quiz-group] button')!;
  button.click();
  under.root.querySelector<HTMLInputElement>('input[data-active-answer]')!.value = '2';
  button.click();
  expect(under.root.querySelector('.active-quiz-status')!.textContent).toBe('Score: 1 of 1');
});
