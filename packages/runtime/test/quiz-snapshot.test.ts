// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { createSession } from '@vchernoy/calc';
import { mount, type CompletedQuizAttempt, type MountOptions, type QuizState } from '../src/index.js';

// #301: Start / Check / Retake, per-group snapshots, Reset, and host state.
const source = '```calc\ninput price = 40 in 0..100\ninput variant = 1 in 1..9\nbonus = randInt(variant, 1, 5)\n```\n\n' +
  'Price :slider{input=price}\n\n' +
  ':::question{type=number}\nWhat is 10% of :value[price]? Then add :value[bonus]. $x = {{price}}$\n\n:answer[price / 10 + bonus]\n:::\n\n' +
  ':::question{type=single}\nPick one\n\n::choice[Right]{correct}\n::choice[Wrong]\n:::\n\n' +
  'Between the questions.\n\n::quiz-submit[Check]{seed=variant}\n\n' +
  'Unrelated :value[price]\n\n' +
  ':::question{type=number}\nTwo plus two?\n\n:answer[4]\n:::\n\n::quiz-submit[Check it]{start="Begin" retake="Again"}\n';

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); document.body.innerHTML = ''; });

/** A scripted seed source: returns the queued offsets in order, then 0, and counts calls. */
function scripted(...offsets: number[]) {
  const calls: number[] = [];
  const source = (size: number) => { calls.push(size); return offsets.shift() ?? 0; };
  return { source, calls };
}

function setup(options: MountOptions = {}, text = source) {
  const rendered = renderActive(text, { quizManifest: true });
  expect(rendered.messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = rendered.html;
  document.body.append(root);
  const attempts: CompletedQuizAttempt[] = [];
  const states: QuizState[] = [];
  const live = mount(root, {
    quiz: rendered.quiz, quizSeedSource: scripted(3, 5, 0).source,
    onQuizAttempt: attempt => attempts.push(attempt), onQuizState: state => states.push(state),
    loadKatex: async () => ({ renderToString: (tex: string) => `<span class="k">${tex}</span>` }), ...options,
  });
  cleanups.push(() => live.destroy());
  const group = (id = 'quiz-1') => root.querySelector<HTMLElement>(`[data-active-quiz-group="${id}"]`)!;
  const button = (id = 'quiz-1') => group(id).querySelector<HTMLButtonElement>('button')!;
  const status = (id = 'quiz-1') => group(id).querySelector('.active-quiz-status')!.textContent;
  const question = (id: string) => root.querySelector<HTMLElement>(`[data-active-question="${id}"]`)!;
  const answer = (id = 'question-1') => root.querySelector<HTMLInputElement>(`input[data-active-answer="${id}"]`)!;
  const choice = (id: string, c: string) => root.querySelector<HTMLInputElement>(`input[data-active-choice="${id}"][value="${c}"]`)!;
  const slider = () => root.querySelector<HTMLInputElement>('input[data-active-input="price"]')!;
  const move = (value: number) => { slider().value = String(value); slider().dispatchEvent(new Event('input', { bubbles: true })); };
  const outputs = (id: string) => [...question(id).querySelectorAll('output')].map(el => el.textContent);
  const note = (id = 'quiz-1') => {
    const el = [...root.querySelectorAll<HTMLElement>('.active-quiz-note')][Number(id.slice(5)) - 1]!;
    return el.hidden ? null : el.textContent;
  };
  const feedback = (id: string) => question(id).querySelector('.active-question-feedback')?.textContent ?? null;
  const intro = (n = 0) => root.querySelectorAll<HTMLElement>('.active-quiz-intro')[n]!;
  return { root, live, rendered, attempts, states, group, button, status, question, answer, choice, move, outputs, note, feedback, intro };
}
/** `bonus` for a seed, through the mounted program (the document never holds the drawn seed). */
const bonusFor = (live: ReturnType<typeof setup>['live'], seed: number): number => {
  const session = createSession(live.program);
  session.set('variant', seed);
  return (session.get('bonus') as { value: number }).value;
};

it('before Start, hides the questions and shows an intro line with the Start button where the group begins', () => {
  const ui = setup();
  for (const id of ['question-1', 'question-2', 'question-3']) expect(ui.question(id).hidden).toBe(true);
  expect(ui.intro(0).textContent).toBe('Quiz · 2 questions');
  expect(ui.intro(1).textContent).toBe('Quiz · 1 question');
  // Intro, then the submit block, then the (hidden) first question.
  expect(ui.intro(0).nextElementSibling).toBe(ui.group());
  expect(ui.group().nextElementSibling?.classList.contains('active-quiz-note')).toBe(true);
  expect(ui.group().nextElementSibling?.nextElementSibling).toBe(ui.question('question-1'));
  expect([ui.button().textContent, ui.button().disabled, ui.status()]).toEqual(['Start', false, '']);
  // The prose between questions stays; the reader just can't answer yet.
  expect(ui.root.textContent).toContain('Between the questions.');
});

it('moves through Start → Check → Retake → Check and puts the button back in its authored place', () => {
  const ui = setup();
  ui.button().click();
  expect([ui.button().textContent, ui.intro(0).hidden, ui.question('question-1').hidden, ui.question('question-2').hidden]).toEqual(['Check', true, false, false]);
  // The submit block is back after the prose that follows the last question.
  expect(ui.group().previousElementSibling?.textContent).toBe('Between the questions.');
  expect(document.activeElement).toBe(ui.answer());
  // The other group is untouched.
  expect([ui.button('quiz-2').textContent, ui.question('question-3').hidden]).toEqual(['Begin', true]);
  ui.answer().value = String(4 + bonusFor(ui.live, 4));
  ui.choice('question-2', 'choice-1').checked = true;
  ui.button().click();
  expect([ui.button().textContent, ui.status(), ui.feedback('question-1'), ui.answer().disabled]).toEqual(['Retake', 'Score: 2 of 2', 'Correct (1 of 1)', true]);
  ui.button().click();
  expect([ui.button().textContent, ui.status(), ui.feedback('question-1'), ui.answer().value, ui.answer().disabled]).toEqual(['Check', '', null, '', false]);
  expect(ui.choice('question-2', 'choice-1').checked).toBe(false);
});

it('uses authored start and retake labels, and the Check label from the submit text', () => {
  const ui = setup();
  expect(ui.button('quiz-2').textContent).toBe('Begin');
  ui.button('quiz-2').click();
  expect(ui.button('quiz-2').textContent).toBe('Check it');
  ui.button('quiz-2').click();
  expect(ui.button('quiz-2').textContent).toBe('Again');
  ui.button('quiz-2').click();
  expect(ui.button('quiz-2').textContent).toBe('Check it');
});

it('takes a snapshot at Start: later input changes do not change the questions, the answer or the result', async () => {
  const ui = setup();
  ui.button().click();
  const bonus = bonusFor(ui.live, 4);
  expect(ui.outputs('question-1')).toEqual(['40', String(bonus)]);
  await ui.live.settled();
  const math = () => ui.question('question-1').querySelector<HTMLElement>('[data-active-tex]')!.innerHTML;
  const before = math();
  expect(ui.note()).toBeNull();
  ui.move(70);
  await ui.live.settled();
  // The document follows the slider; the started quiz does not.
  expect([...ui.root.querySelectorAll('output')].at(-1)!.textContent).toBe('70');
  expect(ui.outputs('question-1')).toEqual(['40', String(bonus)]);
  expect(math()).toBe(before);
  expect(ui.note()).toBe('This quiz uses the values from when you started. Retake to use the new ones.');
  // The note is about this group only: the static group reads nothing.
  expect(ui.note('quiz-2')).toBeNull();
  ui.answer().value = String(4 + bonus);
  ui.button().click();
  expect(ui.feedback('question-1')).toBe('Correct (1 of 1)');
  expect(ui.note()).not.toBeNull();
  // Moving back to the snapshot's value hides the note.
  ui.move(40);
  expect(ui.note()).toBeNull();
  ui.move(70);
  // Retake takes the new value.
  ui.button().click();
  expect(ui.outputs('question-1')[0]).toBe('70');
  await ui.live.settled();
  expect(ui.question('question-1').querySelector('.k')!.textContent).toBe('x = {70}');
  expect(ui.note()).toBeNull();
  ui.answer().value = String(7 + bonusFor(ui.live, 7));
  ui.button().click();
  expect(ui.feedback('question-1')).toBe('Correct (1 of 1)');
});

it('never writes the seed to the document session, and ignores a seed in initialInputs', () => {
  const ui = setup({ initialInputs: new Map([['variant', 8], ['price', 50]]) });
  expect(ui.live.session.inputValues()).toEqual(new Map([['price', 50], ['variant', 1]]));
  ui.button().click();
  ui.button().click();
  ui.button().click();
  expect(ui.live.session.inputValues().get('variant')).toBe(1);
  // Start drew 1 + 3; Retake drew offset 5 among the eight others, which skips past 4 to 7.
  expect(ui.live.quizState().groups[0]!.inputs).toEqual([['price', 50], ['variant', 7]]);
});

it('draws with quizSeedSource on Start and on Retake, never on Check or before Start', () => {
  const seeds = scripted(2, 2);
  const ui = setup({ quizSeedSource: seeds.source });
  expect(seeds.calls).toEqual([]);
  ui.button().click();
  // Range 1..9: nine values at Start; eight others at Retake.
  expect(seeds.calls).toEqual([9]);
  ui.button().click();
  expect(seeds.calls).toEqual([9]);
  ui.button().click();
  expect(seeds.calls).toEqual([9, 8]);
  expect(ui.live.quizState().groups[0]!.inputs).toContainEqual(['variant', 4]);
  // The unseeded group draws nothing.
  ui.button('quiz-2').click();
  expect(seeds.calls).toEqual([9, 8]);
});

it('Reset returns every group to Not started and clears it', () => {
  const ui = setup();
  ui.button().click();
  ui.answer().value = '12';
  ui.button().click();
  ui.button('quiz-2').click();
  ui.answer('question-3').value = '4';
  ui.move(10);
  ui.button().focus();
  ui.live.resetInputs();
  expect(ui.live.session.inputValues().get('price')).toBe(40);
  for (const id of ['quiz-1', 'quiz-2']) {
    expect([ui.status(id), ui.note(id)]).toEqual(['', null]);
  }
  expect([ui.button().textContent, ui.button('quiz-2').textContent]).toEqual(['Start', 'Begin']);
  for (const id of ['question-1', 'question-2', 'question-3']) {
    expect(ui.question(id).hidden).toBe(true);
    expect(ui.feedback(id)).toBeNull();
  }
  expect([ui.answer().value, ui.answer().disabled, ui.answer('question-3').value]).toEqual(['', false, '']);
  expect(ui.intro(0).hidden).toBe(false);
  expect(ui.intro(0).nextElementSibling).toBe(ui.group());
  // Focus was in the group, so it moves to its Start button.
  expect(document.activeElement).toBe(ui.button());
  expect(ui.live.quizState().groups.map(group => [group.status, group.inputs.length, group.responses.length])).toEqual([['idle', 0, 0], ['idle', 0, 0]]);
  // Start again takes a fresh snapshot.
  ui.button().click();
  expect(ui.outputs('question-1')[0]).toBe('40');
});

it('runs a static quiz (no inputs) through the same flow with an empty snapshot', () => {
  const ui = setup();
  ui.button('quiz-2').click();
  expect(ui.live.quizState().groups[1]).toMatchObject({ status: 'started', inputs: [] });
  ui.answer('question-3').value = '4';
  ui.button('quiz-2').click();
  expect([ui.status('quiz-2'), ui.attempts[0]!.inputs]).toEqual(['Score: 1 of 1', []]);
});

it('keeps groups independent: each has its own status, snapshot and responses', () => {
  const two = '```calc\ninput n = 2 in 1..9\n```\n\n:edit[N]{input=n}\n\n' +
    ':::question{type=number}\nDouble :value[n]?\n\n:answer[2 * n]\n:::\n\n::quiz-submit[Check]\n\n' +
    ':::question{type=number}\nTriple :value[n]?\n\n:answer[3 * n]\n:::\n\n::quiz-submit[Check]\n';
  const ui = setup({}, two);
  const edit = ui.root.querySelector<HTMLInputElement>('input[data-active-input="n"]')!;
  ui.button('quiz-1').click();
  edit.value = '5'; edit.dispatchEvent(new Event('input', { bubbles: true }));
  ui.button('quiz-2').click();
  expect([ui.outputs('question-1'), ui.outputs('question-2')]).toEqual([['2'], ['5']]);
  expect([ui.note('quiz-1'), ui.note('quiz-2')]).toEqual(['This quiz uses the values from when you started. Retake to use the new ones.', null]);
  ui.answer('question-1').value = '4';
  ui.answer('question-2').value = '15';
  ui.button('quiz-1').click();
  expect([ui.status('quiz-1'), ui.status('quiz-2'), ui.button('quiz-2').textContent]).toEqual(['Score: 1 of 1', '', 'Check']);
  ui.button('quiz-2').click();
  expect(ui.status('quiz-2')).toBe('Score: 1 of 1');
});

it('calls onQuizState after Start, typing, choosing, Check, Retake and Reset, but not on mount, restore or a refused Check', () => {
  const ui = setup();
  expect(ui.states).toEqual([]);
  ui.button().click();
  expect(ui.states.at(-1)!.groups[0]!.status).toBe('started');
  ui.answer().value = '1.';
  ui.answer().dispatchEvent(new Event('input', { bubbles: true }));
  expect(ui.states.at(-1)!.groups[0]!.responses[0]).toEqual({ questionId: 'question-1', type: 'number', text: '1.' });
  ui.choice('question-2', 'choice-2').checked = true;
  ui.choice('question-2', 'choice-2').dispatchEvent(new Event('change', { bubbles: true }));
  expect(ui.states.at(-1)!.groups[0]!.responses[1]).toEqual({ questionId: 'question-2', type: 'single', choices: ['choice-2'] });
  expect(ui.states).toHaveLength(3);
  ui.answer().value = 'abc';
  ui.button().click();
  expect(ui.status()).toBe('Enter a number for each numeric answer, or leave it empty.');
  expect(ui.states).toHaveLength(3);
  ui.answer().value = '1';
  ui.button().click();
  expect(ui.states.at(-1)!.groups[0]!.status).toBe('checked');
  ui.button().click();
  expect(ui.states.at(-1)!.groups[0]!.status).toBe('started');
  ui.live.resetInputs();
  expect(ui.states).toHaveLength(6);
  expect(ui.states.at(-1)!.groups.map(group => group.status)).toEqual(['idle', 'idle']);
  // Every state is the same as the getter's, frozen and free of answer keys.
  expect(ui.states.at(-1)).toEqual(ui.live.quizState());
  expect(Object.isFrozen(ui.states[0]!.groups[0]!.inputs)).toBe(true);
  for (const state of ui.states) expect(JSON.stringify(state)).not.toMatch(/price \/ 10|correct|expected|tolerance|Right|Wrong/);
});

it('captures and restores idle, started (raw unfinished text kept) and checked groups', () => {
  const first = setup();
  first.button().click();
  first.answer().value = '7.';
  first.choice('question-2', 'choice-2').checked = true;
  first.button('quiz-2').click();
  first.answer('question-3').value = '4';
  first.button('quiz-2').click();
  first.move(90);
  const saved = JSON.parse(JSON.stringify(first.live.quizState())) as QuizState;
  expect(saved.groups.map(group => group.status)).toEqual(['started', 'checked']);
  expect(saved.groups[0]!.inputs).toEqual([['price', 40], ['variant', 4]]);
  first.live.destroy();
  document.body.innerHTML = '';

  const restored = setup({ quizState: saved, initialInputs: new Map([['price', 90]]) });
  expect(restored.states).toEqual([]);
  expect(restored.attempts).toEqual([]);
  expect([restored.button().textContent, restored.answer().value, restored.answer().disabled, restored.question('question-1').hidden]).toEqual(['Check', '7.', false, false]);
  expect(restored.choice('question-2', 'choice-2').checked).toBe(true);
  // The snapshot, not the document, drives the questions; the note says so.
  expect(restored.outputs('question-1')).toEqual(['40', String(bonusFor(restored.live, 4))]);
  expect(restored.note()).not.toBeNull();
  // Checked: feedback recomputed, locked, no attempt notification.
  expect([restored.button('quiz-2').textContent, restored.status('quiz-2'), restored.feedback('question-3'), restored.answer('question-3').disabled]).toEqual(['Again', 'Score: 1 of 1', 'Correct (1 of 1)', true]);
  expect(restored.live.quizState()).toEqual(saved);
  // Idle restores as idle.
  restored.live.resetInputs();
  const idle = restored.live.quizState();
  restored.live.destroy();
  document.body.innerHTML = '';
  const again = setup({ quizState: idle });
  expect([again.button().textContent, again.question('question-1').hidden]).toEqual(['Start', true]);
});

it('restores a seeded group with its snapshot seed and the choice order it gives', () => {
  const choices = '```calc\ninput v = 1 in 1..1000\n```\n\n:::question{type=single}\nPick\n\n::choice[A]{correct}\n::choice[B]\n::choice[C]\n::choice[D]\n:::\n\n::quiz-submit[Check]{seed=v}\n';
  const order = (ui: ReturnType<typeof setup>) => [...ui.root.querySelectorAll<HTMLInputElement>('input[data-active-choice]')].map(el => el.value);
  const first = setup({ quizSeedSource: () => 500 }, choices);
  first.button().click();
  const saved = first.live.quizState();
  const shown = order(first);
  first.live.destroy();
  document.body.innerHTML = '';
  const restored = setup({ quizState: saved, quizSeedSource: () => { throw new Error('must not draw'); } }, choices);
  expect(order(restored)).toEqual(shown);
  expect(restored.live.quizState()).toEqual(saved);
});

it('ignores stale and invalid entries per group', () => {
  const first = setup();
  first.button().click();
  first.button('quiz-2').click();
  first.answer('question-3').value = '4';
  const saved = JSON.parse(JSON.stringify(first.live.quizState())) as { version: 1; groups: Record<string, unknown>[] };
  first.live.destroy();
  document.body.innerHTML = '';
  const variants: [string, unknown][] = [
    ['stale fingerprint', { ...saved.groups[0], fingerprint: 'v3-0000000000000000' }],
    ['previous fingerprint version', { ...saved.groups[0], fingerprint: 'v2-' + String(saved.groups[0]!.fingerprint).slice(3) }],
    ['old fingerprint version', { ...saved.groups[0], fingerprint: 'v1-' + String(saved.groups[0]!.fingerprint).slice(3) }],
    ['unknown status', { ...saved.groups[0], status: 'done' }],
    ['missing input', { ...saved.groups[0], inputs: [['price', 40]] }],
    ['extra input', { ...saved.groups[0], inputs: [['price', 40], ['variant', 4], ['bonus', 1]] }],
    ['duplicate input', { ...saved.groups[0], inputs: [['price', 40], ['price', 40]] }],
    ['input out of range', { ...saved.groups[0], inputs: [['price', 400], ['variant', 4]] }],
    ['seed out of range', { ...saved.groups[0], inputs: [['price', 40], ['variant', 12]] }],
    ['seed not an integer', { ...saved.groups[0], inputs: [['price', 40], ['variant', 4.5]] }],
    ['not finite', { ...saved.groups[0], inputs: [['price', null], ['variant', 4]] }],
    ['unknown question', { ...saved.groups[0], responses: [{ questionId: 'question-9', type: 'number', text: '' }] }],
    ['wrong type', { ...saved.groups[0], responses: [{ questionId: 'question-1', type: 'single', choices: [] }] }],
    ['unknown choice', { ...saved.groups[0], responses: [{ questionId: 'question-2', type: 'single', choices: ['choice-9'] }] }],
    ['two single choices', { ...saved.groups[0], responses: [{ questionId: 'question-2', type: 'single', choices: ['choice-1', 'choice-2'] }] }],
    ['long text', { ...saved.groups[0], responses: [{ questionId: 'question-1', type: 'number', text: '1'.repeat(1001) }] }],
    ['checked with text that is not a number', { ...saved.groups[0], status: 'checked', responses: [{ questionId: 'question-1', type: 'number', text: 'x' }] }],
    ['not an object', 7],
    ['throwing getter', Object.defineProperty({ group: 'quiz-1' }, 'fingerprint', { get() { throw new Error('boom'); } })],
  ];
  for (const [label, entry] of variants) {
    const ui = setup({ quizState: { version: 1, groups: [entry, saved.groups[1]] } });
    expect([label, ui.live.quizState().groups[0]!.status, ui.button().textContent, ui.question('question-1').hidden]).toEqual([label, 'idle', 'Start', true]);
    // The other group's valid entry still restores.
    expect([label, ui.live.quizState().groups[1]!.status, ui.answer('question-3').value]).toEqual([label, 'started', '4']);
    ui.live.destroy();
    document.body.innerHTML = '';
  }
  for (const bad of [undefined, null, 'x', { version: 2, groups: saved.groups }, { version: 1, groups: {} }]) {
    const ui = setup({ quizState: bad });
    expect(ui.live.quizState().groups.map(group => group.status)).toEqual(['idle', 'idle']);
    ui.live.destroy();
    document.body.innerHTML = '';
  }
});

it('fingerprints are stable across mounts, ignore positions, and change with anything an attempt depends on', () => {
  const prints = (text = source) => { const ui = setup({}, text); const fp = ui.live.quizState().groups.map(group => group.fingerprint); ui.live.destroy(); document.body.innerHTML = ''; return fp; };
  const a = prints();
  expect(prints()).toEqual(a);
  expect(a[0]).toMatch(/^v3-[0-9a-f]{16}$/);
  // Moving the quiz or editing prose elsewhere keeps the state.
  expect(prints('Intro paragraph.\n\n' + source.replace('Between the questions.', 'Text between.'))).toEqual(a);
  // Each of these is an edit a saved attempt can't survive.
  const edits: [string, string, string][] = [
    ['another choice', '::choice[Wrong]', '::choice[Wrong]\n::choice[Also wrong]'],
    ['a choice label', '::choice[Wrong]', '::choice[Not right]'],
    ['the correct choice', '::choice[Right]{correct}\n::choice[Wrong]', '::choice[Right]\n::choice[Wrong]{correct}'],
    ['an expected value', ':answer[price / 10 + bonus]', ':answer[price / 10 + bonus + 1]'],
    ['a tolerance', ':answer[price / 10 + bonus]', ':answer[price / 10 + bonus]{tolerance=0.5}'],
    ['a calc definition', 'bonus = randInt(variant, 1, 5)', 'bonus = randInt(variant, 1, 6)'],
    ['an input range', 'input variant = 1 in 1..9', 'input variant = 1 in 1..8'],
    // The question itself (#304): its prompt, a binding, a format, a math template.
    ['the prompt', 'What is 10% of', 'What is 20% of'],
    ['a binding', 'Then add :value[bonus].', 'Then add :value[bonus + 1].'],
    ['a format', 'What is 10% of :value[price]?', 'What is 10% of :value[price]{format=fixed:1}?'],
    ['a math template', '$x = {{price}}$', '$x = {{price + 1}}$'],
  ];
  for (const [label, from, to] of edits) expect([label, prints(source.replace(from, to))[0] === a[0]]).toEqual([label, false]);
  // The second group changes with its own constant answer, while the first keeps its fingerprint.
  const other = prints(source.replace(':answer[4]', ':answer[5]'));
  expect(other[1]).not.toBe(a[1]);
  expect(other[0]).toBe(a[0]);
});

it('drops a saved attempt when the answer, the correct choice or a definition it uses changed (#301 review)', () => {
  const save = () => {
    const ui = setup();
    ui.button().click();
    ui.choice('question-2', 'choice-1').checked = true;
    ui.choice('question-2', 'choice-1').dispatchEvent(new Event('change', { bubbles: true }));
    ui.button().click();
    ui.button('quiz-2').click();
    ui.answer('question-3').value = '4';
    ui.answer('question-3').dispatchEvent(new Event('input', { bubbles: true }));
    ui.button('quiz-2').click();
    expect(ui.status('quiz-2')).toBe('Score: 1 of 1');
    const state = ui.live.quizState();
    ui.live.destroy();
    document.body.innerHTML = '';
    return state;
  };
  const saved = save();
  expect(saved.groups.map(group => group.status)).toEqual(['checked', 'checked']);
  const restore = (text: string) => setup({ quizState: saved }, text);
  // The reviewer's case: the same question checked against :answer[4], restored against :answer[5].
  const answer = restore(source.replace(':answer[4]', ':answer[5]'));
  expect([answer.live.quizState().groups[1]!.status, answer.button('quiz-2').textContent, answer.status('quiz-2'), answer.question('question-3').hidden])
    .toEqual(['idle', 'Begin', '', true]);
  expect(answer.live.quizState().groups[0]!.status).toBe('checked');
  answer.live.destroy(); document.body.innerHTML = '';
  const correct = restore(source.replace('::choice[Right]{correct}\n::choice[Wrong]', '::choice[Right]\n::choice[Wrong]{correct}'));
  expect(correct.live.quizState().groups.map(group => group.status)).toEqual(['idle', 'checked']);
  correct.live.destroy(); document.body.innerHTML = '';
  const definition = restore(source.replace('bonus = randInt(variant, 1, 5)', 'bonus = randInt(variant, 2, 5)'));
  // A calc edit drops every group's attempt in that document.
  expect(definition.live.quizState().groups.map(group => group.status)).toEqual(['idle', 'idle']);
  definition.live.destroy(); document.body.innerHTML = '';
  // Unchanged, both come back checked.
  const same = restore(source);
  expect(same.live.quizState()).toEqual(saved);
  expect(same.status('quiz-2')).toBe('Score: 1 of 1');
});

it('evaluates when blocks inside a question from the snapshot', () => {
  const text = '```calc\ninput n = 2 in 1..9\n```\n\n:edit[N]{input=n}\n\n' +
    '::::question{type=number}\nN is :value[n].\n\n:::when[n > 5]\nN is big.\n:::\n\n:answer[n]\n::::\n\n::quiz-submit[Check]\n';
  const ui = setup({}, text);
  const edit = ui.root.querySelector<HTMLInputElement>('input[data-active-input="n"]')!;
  const big = () => ui.question('question-1').querySelector<HTMLElement>('[data-active-when]')!.hidden;
  ui.button().click();
  expect(big()).toBe(true);
  edit.value = '7'; edit.dispatchEvent(new Event('input', { bubbles: true }));
  expect([big(), ui.outputs('question-1')]).toEqual([true, ['2']]);
  ui.button().click();
  ui.button().click();
  expect([big(), ui.outputs('question-1')]).toEqual([false, ['7']]);
});

it('does not move focus on Reset when it was outside the quiz', () => {
  const ui = setup();
  ui.button().click();
  const outside = ui.root.querySelector<HTMLInputElement>('input[data-active-input="price"]')!;
  outside.focus();
  ui.live.resetInputs();
  expect(document.activeElement).toBe(outside);
});

it('restores the authored submit position and removes generated layout before remounting (#304)', () => {
  const ui = setup();
  ui.live.destroy();
  expect(ui.root.querySelectorAll('.active-quiz-intro, .active-quiz-note')).toHaveLength(0);
  expect(ui.group().previousElementSibling?.textContent).toBe('Between the questions.');
  const again = mount(ui.root, { quiz: ui.rendered.quiz });
  cleanups.push(() => again.destroy());
  expect(ui.root.querySelectorAll('.active-quiz-intro')).toHaveLength(2);
  expect(ui.root.querySelectorAll('.active-quiz-note')).toHaveLength(2);
  ui.button().click();
  expect(ui.group().previousElementSibling?.textContent).toBe('Between the questions.');
  expect(ui.question('question-1').hidden).toBe(false);
  again.destroy();
  expect(ui.root.querySelectorAll('.active-quiz-intro, .active-quiz-note')).toHaveLength(0);
  expect(ui.group().previousElementSibling?.textContent).toBe('Between the questions.');
});

it('reads question content before values, locale or choice order change it, and drops an attempt when a binding changed (#304)', () => {
  const fingerprints = (text: string, locale: string) => {
    const rendered = renderActive(text, { quizManifest: true, locale });
    const root = document.createElement('div');
    root.innerHTML = rendered.html;
    document.body.append(root);
    const live = mount(root, { quiz: rendered.quiz, locale, quizSeedSource: scripted(4).source });
    const ui = live.quizState().groups.map(group => group.fingerprint);
    live.destroy();
    document.body.innerHTML = '';
    return ui;
  };
  // Values are rendered per locale ("1,234.5" or "1 234,5"); the fingerprint reads expressions, not values.
  const big = source.replace('input price = 40 in 0..100', 'input price = 1234.5 in 0..10000');
  expect(fingerprints(big, 'ru-RU')).toEqual(fingerprints(big, 'en-US'));
  // A checked attempt saved before a binding in its question changed comes back Not started.
  const first = setup();
  first.button().click();
  first.answer().value = '9';
  first.answer().dispatchEvent(new Event('input', { bubbles: true }));
  first.button().click();
  const saved = first.live.quizState();
  expect(saved.groups[0]!.status).toBe('checked');
  first.live.destroy();
  document.body.innerHTML = '';
  const edited = setup({ quizState: saved }, source.replace('Then add :value[bonus].', 'Then add :value[bonus + 1].'));
  expect([edited.live.quizState().groups[0]!.status, edited.button().textContent, edited.question('question-1').hidden]).toEqual(['idle', 'Start', true]);
  edited.live.destroy();
  document.body.innerHTML = '';
  // Unchanged, it comes back checked, with the shuffled choices restored as they were.
  expect(setup({ quizState: saved }).live.quizState()).toEqual(saved);
});

it('restores a checked seeded group after destroy and a remount of the same DOM (#307)', () => {
  const rendered = renderActive(source, { quizManifest: true });
  const root = document.createElement('div');
  root.innerHTML = rendered.html;
  document.body.append(root);
  const authored = (id: string) => [...root.querySelectorAll<HTMLInputElement>(`input[data-active-choice="${id}"]`)].map(input => input.value);
  const before = authored('question-2');
  const first = mount(root, { quiz: rendered.quiz, quizSeedSource: scripted(3).source });
  const button = () => root.querySelector<HTMLButtonElement>('[data-active-quiz-group="quiz-1"] button')!;
  button().click();
  const right = root.querySelector<HTMLInputElement>('input[data-active-choice="question-2"][value="choice-1"]')!;
  right.checked = true;
  right.dispatchEvent(new Event('change', { bubbles: true }));
  button().click();
  const shuffled = authored('question-2');
  const saved = first.quizState();
  expect(saved.groups[0]!.status).toBe('checked');
  first.destroy();
  // The DOM is left as authored: no feedback, choices back in their authored order.
  expect(root.querySelectorAll('.active-question-feedback')).toHaveLength(0);
  expect(authored('question-2')).toEqual(before);
  const second = mount(root, { quiz: rendered.quiz, quizState: saved, quizSeedSource: () => { throw new Error('must not draw'); } });
  cleanups.push(() => second.destroy());
  expect(second.quizState()).toEqual(saved);
  expect(authored('question-2')).toEqual(shuffled);
  expect(root.querySelectorAll('[data-active-question="question-2"] .active-question-feedback')).toHaveLength(1);
  expect(button().textContent).toBe('Retake');
});

for (const seeded of [false, true]) it(`preserves prose between choice slots on shuffle, destroy and restore (${seeded ? 'seeded' : 'unseeded'}, #309)`, () => {
  const text = (seeded ? '```calc\ninput variant = 1 in 1..9\n```\n\n' : '') +
    ':::question{type=single}\nPick one.\n\n::choice[Right]{correct}\n\nBetween choices.\n\n::choice[Wrong]\n:::\n\n::quiz-submit[Check]' + (seeded ? '{seed=variant}' : '');
  const ui = setup({}, text);
  const question = ui.question('question-1');
  const authored = question.textContent;
  const slots = () => {
    const labels = [...question.querySelectorAll('label')];
    const prose = [...question.querySelectorAll('p')].find(el => el.textContent === 'Between choices.')!;
    expect(labels[0]!.compareDocumentPosition(prose) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(prose.compareDocumentPosition(labels[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  };
  ui.button().click();
  slots();
  ui.choice('question-1', 'choice-1').checked = true;
  ui.button().click();
  const saved = ui.live.quizState();
  ui.live.destroy();
  expect(question.textContent).toBe(authored);
  slots();
  const again = mount(ui.root, { quiz: ui.rendered.quiz, quizState: saved, quizSeedSource: () => { throw new Error('must restore without a draw'); } });
  cleanups.push(() => again.destroy());
  expect(again.quizState()).toEqual(saved);
  slots();
  again.destroy();
  expect(question.textContent).toBe(authored);
});
