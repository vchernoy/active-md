// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import katex from 'katex';
import { renderActive } from '@vchernoy/remark-active';
import type { InputValue } from '@vchernoy/calc';
import { mount } from '../src/index.js';

// #86: array inputs through the runtime's public API (no checkbox control yet).
const source = '```calc\ninput extras = [10] in 0..100\ninput qty = 2 in 1..9\ntotal = qty * 50 + sum(extras)\n```\n\nTotal :value[total], extras :value[len(extras)], insured :value[sum(for x in extras do x == 10)]\n\n$t={{total}}$\n\n:::when[len(extras) > 1]\nSeveral extras\n:::\n\n:edit{input=qty}';
function fixture(text = source) {
  const root = document.createElement('div');
  const rendered = renderActive(text);
  expect(rendered.messages).toEqual([]);
  root.innerHTML = rendered.html;
  document.body.append(root);
  return root;
}
const outputs = (root: HTMLElement) => [...root.querySelectorAll('output')].map(o => o.textContent);
const shown = (root: HTMLElement) => !root.querySelector<HTMLElement>('[data-active-when]')!.hidden;
afterEach(() => { document.body.innerHTML = ''; });

it('renders array-input formulas with the default and updates them live from the session', async () => {
  const root = fixture();
  expect(outputs(root)).toEqual(['110', '1', '1']);
  const live = mount(root, { loadKatex: async () => katex });
  expect(live.session.set('extras', [30, 10, 20])).toBeUndefined();
  await live.settled();
  expect(outputs(root)).toEqual(['160', '3', '1']);
  expect(root.querySelector('math mn')?.textContent).toBe('160');
  expect(shown(root)).toBe(true);
  live.session.set('extras', []);
  await live.settled();
  expect(outputs(root)).toEqual(['100', '0', '0']);
  expect(shown(root)).toBe(false);
  live.destroy();
});

it('restores typed initial inputs in supplied order before the first refresh, and resets them', async () => {
  const root = fixture();
  const live = mount(root, { initialInputs: new Map<string, InputValue>([['extras', [20, 10]], ['qty', 3]]), loadKatex: async () => katex });
  let notifications = 0;
  live.session.subscribe(() => notifications++);
  expect([...live.session.allInputValues()]).toEqual([['qty', 3], ['extras', [20, 10]]]);
  expect([...live.session.inputValues()]).toEqual([['qty', 3]]);
  expect(outputs(root)).toEqual(['180', '2', '1']);
  expect(shown(root)).toBe(true);
  live.resetInputs();
  await live.settled();
  expect([...live.session.allInputValues()]).toEqual([['qty', 2], ['extras', [10]]]);
  expect(outputs(root)).toEqual(['110', '1', '1']);
  expect(root.querySelector<HTMLInputElement>('input[data-active-input="qty"]')!.value).toBe('2');
  expect(notifications).toBe(1);
  live.destroy();
});

it.each<[string, unknown]>([
  ['a numeric snapshot from before the input became an array', 20],
  ['an out-of-range member', [10, 101]],
  ['a nonnumeric member', ['10']],
  ['a string', '10,20'],
  ['null', null],
])('skips %s for an array input and restores the other inputs', (_, value) => {
  const root = fixture();
  const live = mount(root, { initialInputs: new Map([['extras', value as InputValue], ['qty', 4]]) });
  expect([...live.session.allInputValues()]).toEqual([['qty', 4], ['extras', [10]]]);
  expect(outputs(root)).toEqual(['210', '1', '1']);
  live.destroy();
});

it('restores a snapshot whose total fits, even when an earlier selection grows while a later one shrinks', () => {
  const members = (n: number) => `[${Array.from({ length: n }, (_, i) => i).join(', ')}]`;
  const calc = ['input a0 = []', ...Array.from({ length: 8 }, (_, i) => `input a${i + 1} = ${members(250)}`)].join('\n');
  const root = fixture('```calc\n' + calc + '\n```\n\n:value[len(a0)] :value[len(a8)]');
  const range = (n: number) => Array.from({ length: n }, (_, i) => i);
  const live = mount(root, { initialInputs: new Map<string, InputValue>([['a0', range(100)], ['a8', []]]) });
  expect(live.session.allInputValues().get('a0')).toHaveLength(100);
  expect(live.session.allInputValues().get('a8')).toEqual([]);
  expect(outputs(root)).toEqual(['100', '0']);
  live.destroy();
});

it('skips a restored array whose reads throw, instead of failing to mount', () => {
  const root = fixture();
  const hostile = new Proxy([20], { get(target, key, receiver) { if (key === 'length') throw new Error('trap'); return Reflect.get(target, key, receiver); } });
  const live = mount(root, { initialInputs: new Map<string, InputValue>([['extras', hostile], ['qty', 4]]) });
  expect([...live.session.allInputValues()]).toEqual([['qty', 4], ['extras', [10]]]);
  live.destroy();
});

it('round-trips the typed snapshot of one mount into another; the numeric one keeps numbers only', () => {
  const first = mount(fixture());
  first.session.set('extras', [40, 20, 40]);
  first.session.set('qty', 5);
  const typed = first.session.allInputValues();
  const numeric = first.session.inputValues();
  first.destroy();
  document.body.innerHTML = '';
  const second = mount(fixture(), { initialInputs: typed });
  expect([...second.session.allInputValues()]).toEqual([['qty', 5], ['extras', [40, 20, 40]]]);
  second.destroy();
  document.body.innerHTML = '';
  const legacy = mount(fixture(), { initialInputs: numeric });
  expect([...legacy.session.allInputValues()]).toEqual([['qty', 5], ['extras', [10]]]);
  legacy.destroy();
});

it('leaves a quiz group that reads an array input inert, even with a manifest built elsewhere', () => {
  const text = '```calc\ninput extras = [10]\ninput a = 1\n```\n\n:::question{type=number}\nHow many?\n\n:answer[len(extras)]\n:::\n\n::quiz-submit[Check]\n';
  const rendered = renderActive(text, { quizManifest: true });
  expect(rendered.messages.map(m => m.message)).toEqual(['quiz answer: quizzes can\'t read the array input "extras" yet']);
  expect(rendered.quiz).toBeUndefined();
  // A host could still pass a manifest of a similar document; the runtime refuses it too.
  const twin = renderActive(text.replace('len(extras)', 'a'), { quizManifest: true });
  const root = document.createElement('div');
  root.innerHTML = twin.html;
  document.body.append(root);
  const live = mount(root, { quiz: JSON.parse(JSON.stringify(twin.quiz).replace('"a"', '"len(extras)"')) });
  expect(root.querySelector('.active-quiz-status')?.textContent).toBe('This quiz cannot be checked here.');
  live.destroy();
});

it('leaves a quiz group inert when only a value shown in its questions reads an array input', () => {
  const text = '```calc\ninput extras = [10]\n```\n\n:::question{type=number}\nYou chose :value[len(extras)] extras. Answer 1.\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n';
  const rendered = renderActive(text, { quizManifest: true });
  expect(rendered.messages).toEqual([expect.objectContaining({ line: 6, column: 11, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(rendered.quiz).toBeUndefined();
  // A previously compiled document can still reach the runtime: keep its guard covered.
  const twin = renderActive(text.replace(':value[len(extras)]', ':value[1]'), { quizManifest: true });
  expect(twin.messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = twin.html;
  root.querySelector('[data-active-value]')!.setAttribute('data-active-value', 'len(extras)');
  document.body.append(root);
  const live = mount(root, { quiz: twin.quiz });
  expect(root.querySelector('.active-quiz-status')?.textContent).toBe('This quiz cannot be checked here.');
  live.destroy();
});

const mixed = '```calc\ninput lots = [2, 1, 2]\ninput picks = [2, 1]\ninput head = 0\ninput point = { x: 4 }\n```\n\n:value[lots[0]] :value[picks[0]]\n\n';
const options = '\n::option[Two]{value=2}\n::option[One]{value=1}\n::option[Three]{value=3}\n:::';

it.each([':::checkbox[Choose]{input=picks}', ':::select[Choose]{input=picks multiple size=3}'])(
  'only normalizes selection-bound inputs for %s, including actions and restore', control => {
    const root = fixture(mixed + control + options);
    expect(outputs(root)).toEqual(['2', '1']);
    const live = mount(root, { initialInputs: new Map([['lots', [3, 1, 3]], ['picks', [3, 2]]]) });
    const session = live.session;
    expect(outputs(root)).toEqual(['3', '2']);
    expect(session.allInputValues().get('lots')).toEqual([3, 1, 3]);
    expect(session.allInputValues().get('picks')).toEqual([2, 3]);
    let changes = 0;
    session.subscribe(() => changes++);
    expect(session.set('picks', [3, 2])).toBeUndefined();
    expect(changes).toBe(0);
    expect(session.apply('{point: {x: 9}, lots: [2, 1], picks: [1, 1]}')).toContain('chosen more than once');
    expect(session.allInputValues().get('lots')).toEqual([3, 1, 3]);
    expect(changes).toBe(0);
    expect(session.allInputValues().get('point')).toEqual({ x: 4 });
    expect(session.apply('{point: {x: 7}, head: event.value[0], lots: [3, 2, 3], picks: [3, 1]}', { name: 'picks', value: [2, 1] })).toBeUndefined();
    expect(session.inputValues().get('head')).toBe(1);
    expect(session.allInputValues().get('point')).toEqual({ x: 7 });
    expect(session.allInputValues().get('picks')).toEqual([1, 3]);
    expect(session.allInputValues().get('lots')).toEqual([3, 2, 3]);
    expect(changes).toBe(1);
    live.resetInputs();
    expect(outputs(root)).toEqual(['2', '1']);
    live.destroy();
  },
);

it('keeps the selection ordering of the server when an always-hidden widget is omitted', () => {
  const root = fixture(mixed + '::::when[0]\n:::checkbox[Choose]{input=picks}' + options + '\n::::');
  expect(root.querySelector('fieldset')).toBeNull();
  expect(outputs(root)).toEqual(['2', '1']);
  const live = mount(root);
  expect(live.session.allInputValues().get('picks')).toEqual([1, 2]);
  expect(live.session.allInputValues().get('lots')).toEqual([2, 1, 2]);
  live.destroy();
});

it('retains a duplicate-default error after the invalid control is removed from HTML', () => {
  const rendered = renderActive(mixed.replace('picks = [2, 1]', 'picks = [2, 2]') + ':::checkbox[Choose]{input=picks}' + options);
  expect(rendered.messages.some(m => m.message.includes('chosen more than once'))).toBe(true);
  const root = document.createElement('div');
  root.innerHTML = rendered.html;
  const live = mount(root);
  expect(live.session.get('picks')).toMatchObject({ kind: 'error', message: '2 is chosen more than once' });
  live.destroy();
});

it('reports a computed array that changed without reading it for controls (#413)', async () => {
  const root = fixture('```calc\ninput qty = 2 in 1..9\nxs = range(1, qty)\ntotal = sum(xs)\n```\n\nTotal :value[total]\n\n:edit{input=qty}');
  const live = mount(root, { loadKatex: async () => katex });
  const heard: string[][] = [];
  live.session.subscribe(changed => heard.push([...changed].sort()));
  const reads: string[] = [];
  const get = live.session.get.bind(live.session);
  live.session.get = name => { reads.push(name); return get(name); };
  expect(live.session.set('qty', 3)).toBeUndefined();
  await live.settled();
  expect(heard).toEqual([['qty', 'total', 'xs']]);
  expect(outputs(root)).toEqual(['6']);
  // The edit control reads its input; nothing reads the array just because it was reported.
  expect(reads).not.toContain('xs');
  live.destroy();
});
