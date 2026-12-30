// @vitest-environment jsdom
import { DEFAULT_LIMITS, pageStepsUsed, withinPage } from '@vchernoy/calc';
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

it('a value that ran out of steps is tried again when a change elsewhere makes the page cheaper (#661 review)', () => {
  // The last value doesn't read `n`, so the change alone doesn't reach it.
  const page = many + ':value[light * 2]\n';
  // Stopped in the render, and stopped in the browser.
  for (const { live, values } of [setup(calc() + page), setup(calc(3) + page, new Map([['n', 200], ['free', 4]]))]) {
    expect(values().at(-1)).toBe(FULL);
    live.session.set('n', 3);
    expect(values()).not.toContain(FULL);
    expect(values().at(-1)).toBe(String((live.session.inputValues().get('free')! + 1) * 2));
  }
});

it('a control stays usable on a page past the limit', () => {
  const page = ':edit{input=n disabled="free == 0"}\n\n' + many + ':value[light]\n';
  const { root, live } = setup(calc(3).replace(':edit{input=n}\n', '') + page, new Map([['n', 200]]));
  const control = root.querySelector<HTMLInputElement>('input[data-active-input="n"]')!;
  expect(root.textContent).toContain(FULL);
  expect(control.disabled).toBe(false);
  live.session.set('free', 0);
  expect(control.disabled).toBe(true);
});

it('initial inputs are one change, not one evaluation of the document each', () => {
  // The definitions take most of `maxSteps`; twelve passes over them would be past the page's limit.
  const inputs = Array.from({ length: 12 }, (_, i) => `input a${i} = 1 in 0..9`).join('\n');
  const sum = Array.from({ length: 12 }, (_, i) => `a${i}`).join(' + ');
  const md = '```calc\n' + inputs + `\nb = sum(for i in range(1, 100) do i * (${sum}))\n` + '```\n\n:value[b]\n\n:value[b + 1]\n';
  const own = { ...DEFAULT_LIMITS, maxSteps: 10_000, maxPageSteps: 20_000 };
  const root = document.createElement('div');
  root.innerHTML = renderActive(md, { limits: own }).html;
  mount(root, { limits: own, initialInputs: new Map(Array.from({ length: 12 }, (_, i) => [`a${i}`, 2])) });
  expect([...root.querySelectorAll('output')].map(o => o.textContent)).toEqual(['121,200', '121,201']);
});

it('a quiz on a page past the limit starts, and its saved attempt comes back', () => {
  const { root, live } = setup(calc(3) + many + quiz, new Map([['n', 200]]));
  expect(root.textContent).toContain(FULL);
  const find = () => ({
    button: root.querySelector<HTMLButtonElement>('[data-active-quiz-group] button')!,
    status: root.querySelector('.active-quiz-status')!,
    answer: root.querySelector<HTMLInputElement>('input[data-active-answer]')!,
  });
  find().button.click();
  find().answer.value = '2';
  find().button.click();
  expect(find().status.textContent).toBe('Score: 1 of 1');
  const quizState = live.quizState();
  live.destroy();
  const rendered = renderActive(calc(3) + many + quiz, { limits, quizManifest: true });
  root.innerHTML = rendered.html;
  mount(root, { limits, quiz: rendered.quiz, quizState, initialInputs: new Map([['n', 200]]) });
  expect(find().status.textContent).toBe('Score: 1 of 1');
});

it('quiz groups past the limit of their own pass say that they cannot be checked', () => {
  // Every group evaluates the definitions again.
  const heavy = '```calc\ninput n = 200 in 0..5000\nlight = sum(range(1, n)) + sum(range(1, n)) + sum(range(1, n))\n```\n\n';
  const { root } = setup(heavy + quiz.repeat(20));
  const status = [...root.querySelectorAll('.active-quiz-status')].map(el => el.textContent);
  expect(status).toHaveLength(20);
  expect(status[0]).toBe('');
  expect(status.at(-1)).toBe('This quiz cannot be checked here.');
});

it('values the browser restored are updates of their own', () => {
  // Each restored input redraws every value, which takes more than half of the page's steps.
  const inputs = Array.from({ length: 6 }, (_, i) => `input a${i} = 1 in 0..9`).join('\n');
  const sum = Array.from({ length: 6 }, (_, i) => `a${i}`).join(' + ');
  const md = '```calc\n' + inputs + '\n```\n\n' + Array.from({ length: 6 }, (_, i) => `:edit{input=a${i}}\n\n`).join('') +
    Array.from({ length: 4 }, (_, i) => `:value[sum(for i in range(1, 30) do i * (${sum})) + ${i}]\n\n`).join('');
  const root = document.createElement('div');
  root.innerHTML = renderActive(md, { limits }).html;
  for (const input of root.querySelectorAll('input')) input.value = '2';
  mount(root, { limits });
  expect([...root.querySelectorAll('output')].map(o => o.textContent)).toEqual(['5,580', '5,581', '5,582', '5,583']);
});

it('checking a quiz has a limit of its own', () => {
  const answers = Array.from({ length: 12 }, (_, i) => `:::question{type=number}\nQ${i}?\n\n:answer[sum(range(1, n)) + sum(range(1, n)) + sum(range(1, n)) + ${i}]\n:::\n\n`).join('');
  const { root } = setup(calc() + answers + '::quiz-submit[Check]\n');
  const button = root.querySelector<HTMLButtonElement>('[data-active-quiz-group] button')!;
  button.click();
  button.click();
  expect(root.querySelector('.active-quiz-status')!.textContent).toBe('This quiz could not be checked.');
});

it('a quiz works after a condition or a chart that the limit stopped', () => {
  const page = calc() + many + ':::when[n > 5]\nshown\n:::\n\n' + quiz;
  const rendered = renderActive(page, { limits, quizManifest: true });
  expect(rendered.messages.every(m => m.severity === 'warning')).toBe(true);
  expect(rendered.messages.at(-1)).toMatchObject({ severity: 'warning', message: `in :::when[n > 5]: ${FULL.slice(2)}` });
  expect(rendered.quiz).toBeDefined();
  expect(rendered.html).not.toContain(':answer');
});

it('charts with live labels recover with one change', () => {
  const chart = ':::line[L]{rows="range(1, 5)" x=row limit=5}\n' + Array.from({ length: 8 }, (_, i) => `::series[S {{light + ${i}}}]{value="row * light"}\n`).join('') + ':::\n\n';
  const { root, live } = setup(calc() + many + chart.repeat(3));
  expect(root.textContent).toContain(FULL);
  live.session.set('n', 3);
  expect(root.textContent).not.toContain(FULL);
});

it('a display that can never fit is not tried again by every change', () => {
  // The bars take the whole limit alone, and don't read `free`.
  const bars = ':::bars[B]\n' + Array.from({ length: 6 }, (_, i) => `::bar[B${i}]{value="sum(range(1, n)) * 2 + sum(range(1, n)) * 3 + sum(range(1, n)) + ${i}"}`).join('\n') + '\n:::\n\n';
  const { root, live } = setup(calc() + bars + ':value[light]\n');
  expect(root.textContent).toContain(FULL);
  const used: number[] = [];
  for (let i = 2; i < 6; i++) withinPage(limits, () => { live.session.set('free', i); used.push(pageStepsUsed()); });
  expect(root.querySelector('output')!.textContent).toBe('6');
  expect(Math.max(...used.slice(1))).toBeLessThan(0.1);
  live.session.set('n', 1);
  expect(root.textContent).not.toContain(FULL);
});

it('a chart with a live label keeps its drawing when other values are tried again', () => {
  // The chart costs little and comes first; the values after it take more than the limit together.
  const chart = ':::bars[B]\n::bar[Row]\n::segment[S {{light}}]{value="light + 1"}\n::segment[T]{value=3}\n:::\n\n';
  const page = chart + Array.from({ length: 9 }, (_, i) => `:value[sum(range(1, light + 898)) + ${i}]\n\n`).join('') + ':value[sum(range(1, n))]\n';
  const { root, live } = setup(calc(900).replace(':edit{input=free}', ':edit{input=other}').replace('light =', 'input other = 1 in 0..9\nlight =') + page);
  const figure = () => root.querySelector('figure')!.textContent;
  const before = figure();
  expect(before).not.toContain('⚠');
  live.session.set('n', 3);
  expect(figure()).toBe(before);
  live.session.set('other', 2);
  expect(figure()).toBe(before);
});

it('a heavy chart with a live label is drawn once by an update', () => {
  // The chart takes more than half of the limit.
  const chart = ':::bars[B]\n::bar[Row]\n::segment[S {{light}}]{value="sum(range(1, 750 + n)) + light"}\n::segment[T]{value="sum(range(1, 750 + n)) * 2"}\n:::\n\n';
  const page = (n: number) => calc(n) + chart + Array.from({ length: 4 }, (_, i) => `:value[sum(range(1, n)) + ${i}]\n\n`).join('');
  const { root, live } = setup(page(1000));
  expect(root.textContent).toContain('⚠');
  live.session.set('n', 5);
  expect(renderActive(page(5), { limits }).html).not.toContain('⚠');
  expect(root.textContent).not.toContain('⚠');
});
