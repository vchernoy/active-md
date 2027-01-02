// @vitest-environment jsdom
import { URL as NodeURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { Blob as NodeBlob } from 'node:buffer';
import { beforeEach, expect, it, vi } from 'vitest';
import { loan, loanText } from './loan-fixture';
import { installRenderWorker, waitForRender } from './render-fixture';

beforeEach(() => {
  installRenderWorker();
  vi.resetModules();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  // jsdom's Blob has no stream(); share links compress through it.
  vi.stubGlobal('Blob', NodeBlob);
  localStorage.clear();
  history.replaceState(null, '', '/');
  document.documentElement.innerHTML = readFileSync(new NodeURL('../index.html', import.meta.url), 'utf8');
});

it('preserves accepted inputs across mode switches, with explicit reset and source isolation', async () => {
  const text = '```calc\ninput x = 2 in 1..10\ninput seed = 3\ny = x + seed\n```\n\n:input[x] :value[y]';
  localStorage.setItem('active-md.playground.source.v1', text);
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('edit'));
  await waitForRender();
  const click = (id: string) => document.getElementById(id)!.click();
  const control = () => document.querySelector<HTMLInputElement>('[data-active-input="x"]')!;
  click('mode-view'); await waitForRender();
  control().value = '5'; control().dispatchEvent(new Event('input'));
  expect(document.querySelector('output')!.textContent).toBe('8');
  click('mode-edit'); click('mode-view'); await waitForRender();
  expect(control().value).toBe('5');
  expect(document.querySelector('output')!.textContent).toBe('8');
  expect(localStorage.getItem('active-md.playground.source.v1')).toBe(text);
  click('reset-values');
  expect(control().value).toBe('2');
  expect(document.querySelector('output')!.textContent).toBe('5');
  control().value = '6'; control().dispatchEvent(new Event('input'));
  click('mode-edit');
  const source = document.getElementById('source') as HTMLTextAreaElement;
  source.value = text + '\n\nEdited'; source.dispatchEvent(new Event('input'));
  click('mode-view'); await waitForRender();
  expect(control().value).toBe('2');
  expect(document.getElementById('reader-state-help')!.textContent).toContain('authored defaults');
});

it('shares current values only when Include my values is ticked; it starts unticked (#293)', async () => {
  const text = '```calc\ninput x = 2 in 1..10\ny = x * 10\n```\n\n:input[x] :value[y]';
  localStorage.setItem('active-md.playground.source.v1', text);
  const writes: string[] = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { writes.push(t); } } });
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('edit'));
  await waitForRender();
  const box = document.getElementById('share-values') as HTMLInputElement;
  expect(box.checked).toBe(false);
  document.getElementById('mode-view')!.click(); await waitForRender();
  const control = document.querySelector<HTMLInputElement>('[data-active-input="x"]')!;
  control.value = '7'; control.dispatchEvent(new Event('input'));
  const { decodeShare } = await import('../src/share');
  document.getElementById('share')!.click();
  await vi.waitFor(() => expect(writes).toHaveLength(1));
  expect(await decodeShare(new URL(writes[0]!).hash)).toEqual({ text });
  expect(document.getElementById('status')!.textContent).toContain('Include my values');
  box.checked = true;
  document.getElementById('share')!.click();
  await vi.waitFor(() => expect(writes).toHaveLength(2));
  expect(await decodeShare(new URL(writes[1]!).hash)).toEqual({ text, inputs: new Map([['x', 7]]) });
  expect(document.getElementById('status')!.textContent).toContain('includes your current values');
});

it('opens a link with the sender\'s values without touching values saved here (#293)', async () => {
  const text = '```calc\ninput x = 2 in 1..10\ninput z = 1 in 1..5\ny = x * 10 + z\n```\n\n:input[x] :input[z] :value[y]';
  const { encodeDocument } = await import('../src/share');
  const saved = JSON.stringify({ source: 'other', inputs: { x: 3 } });
  localStorage.setItem('active-md.playground.inputs.v1:draft', saved);
  // z = 99 is outside its control's range: the runtime drops it and keeps the default.
  history.replaceState(null, '', '/' + await encodeDocument(text, new Map([['x', 9], ['z', 99]])));
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('view'));
  await waitForRender();
  expect(document.querySelector<HTMLInputElement>('[data-active-input="x"]')!.value).toBe('9');
  expect(document.querySelector('output')!.textContent).toBe('91');
  expect(document.getElementById('status')!.textContent).toContain('sender\'s values');
  const control = document.querySelector<HTMLInputElement>('[data-active-input="x"]')!;
  control.value = '4'; control.dispatchEvent(new Event('input'));
  expect(localStorage.getItem('active-md.playground.inputs.v1:draft')).toBe(saved);
  document.getElementById('reset-values')!.click();
  expect(document.querySelector<HTMLInputElement>('[data-active-input="x"]')!.value).toBe('2');
  expect(localStorage.getItem('active-md.playground.inputs.v1:draft')).toBe(saved);
});

it('opens a link with damaged values using authored defaults, and says so (#293)', async () => {
  const text = '```calc\ninput x = 2 in 1..10\n```\n\n:input[x]';
  const { encodeDocument } = await import('../src/share');
  history.replaceState(null, '', '/' + await encodeDocument(text) + '&in=!!!');
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('view'));
  await waitForRender();
  expect(document.querySelector<HTMLInputElement>('[data-active-input="x"]')!.value).toBe('2');
  expect(document.getElementById('status')!.textContent).toContain('values are damaged');
});

it('refuses to share values that would not fit, and says how to share anyway (#293)', async () => {
  const text = '```calc\n' + Array.from({ length: 1001 }, (_, i) => `input v${i} = ${i}`).join('\n') + '\n```';
  localStorage.setItem('active-md.playground.source.v1', text);
  const writes: string[] = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { writes.push(t); } } });
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('edit'));
  await waitForRender();
  document.getElementById('mode-view')!.click(); await waitForRender();
  (document.getElementById('share-values') as HTMLInputElement).checked = true;
  document.getElementById('share')!.click();
  await vi.waitFor(() => expect(document.getElementById('status')!.textContent).toContain('too many values'));
  expect(document.getElementById('status')!.textContent).toContain('untick Include my values');
  expect(writes).toHaveLength(0);
  expect(location.hash).toBe('');
});

it('leaves quiz seeds out of shared values: each visit draws its own variant (#293)', async () => {
  const text = '```calc\ninput x = 2 in 1..10\ninput variant = 1 in 1..1000\np = randInt(variant, 1, 9)\n```\n\n:input[x]\n\n:::question{type=number}\nWhat is :value[p]?\n\n:answer[p]\n:::\n\n::quiz-submit[Check]{seed=variant}';
  localStorage.setItem('active-md.playground.source.v1', text);
  const writes: string[] = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { writes.push(t); } } });
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('edit'));
  await waitForRender();
  document.getElementById('mode-view')!.click(); await waitForRender();
  const control = document.querySelector<HTMLInputElement>('[data-active-input="x"]')!;
  control.value = '6'; control.dispatchEvent(new Event('input'));
  (document.getElementById('share-values') as HTMLInputElement).checked = true;
  document.getElementById('share')!.click();
  await vi.waitFor(() => expect(writes).toHaveLength(1));
  const { decodeShare } = await import('../src/share');
  expect((await decodeShare(new URL(writes[0]!).hash))?.inputs).toEqual(new Map([['x', 6]]));
});

it('shares quiz questions and answers only when asked; the recipient sees them, checked (#318)', async () => {
  const text = '```calc\ninput variant = 1 in 1..1000\na = randInt(variant, 2, 9)\nb = randInt(variant, 2, 9, 1)\n```\n\n' +
    ':::question{type=number}\nVariant :value[variant]: what is :value[a] × :value[b]?\n\n:answer[a * b]\n:::\n\n::quiz-submit[Check]{seed=variant}\n';
  localStorage.setItem('active-md.playground.source.v1', text);
  const writes: string[] = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { writes.push(t); } } });
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('edit'));
  await waitForRender();
  const label = document.getElementById('share-quiz-label')!;
  const box = document.getElementById('share-quiz') as HTMLInputElement;
  expect(label.hidden).toBe(false);
  expect(box.checked).toBe(false);
  const click = (id: string) => document.getElementById(id)!.click();
  const { decodeShare } = await import('../src/share');
  const share = async () => { const n = writes.length; click('share'); await vi.waitFor(() => expect(writes).toHaveLength(n + 1)); return decodeShare(new URL(writes[n]!).hash); };
  const quizButton = () => document.querySelector<HTMLButtonElement>('button.active-quiz-check')!;
  const outputs = () => [...document.querySelectorAll('[data-active-question] output')].map(o => o.textContent);
  const answer = () => document.querySelector<HTMLInputElement>('input[data-active-answer]')!;
  const quizStatus = () => document.querySelector('.active-quiz-status')!.textContent;

  click('mode-view'); await waitForRender();
  // Ticked before Start: nothing to include yet.
  box.checked = true;
  expect((await share())?.quiz).toBeUndefined();
  expect(document.getElementById('status')!.textContent).toContain('No quiz was started');
  quizButton().click(); // Start
  const [, a, b] = outputs().map(Number);
  answer().value = String(a! * b!); answer().dispatchEvent(new Event('input'));
  quizButton().click(); // Check
  expect(quizStatus()).toBe('Score: 1 of 1');
  const question = outputs();
  // Progress survives Edit and View.
  click('mode-edit'); click('mode-view'); await waitForRender();
  expect(quizStatus()).toBe('Score: 1 of 1');
  expect(outputs()).toEqual(question);
  // Unticked: no quiz state in the link.
  box.checked = false;
  expect((await share())?.quiz).toBeUndefined();
  box.checked = true;
  const shared = await share();
  expect(shared?.quiz).toMatchObject({ version: 1, groups: [{ status: 'checked' }] });
  expect(document.getElementById('status')!.textContent).toContain('your quiz questions and answers');
  const link = new URL(writes.at(-1)!).hash;

  // The recipient, in a fresh browser.
  vi.resetModules();
  localStorage.clear();
  document.documentElement.innerHTML = readFileSync(new NodeURL('../index.html', import.meta.url), 'utf8');
  history.replaceState(null, '', '/' + link);
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('view'));
  await waitForRender();
  expect(outputs()).toEqual(question);
  expect(answer().value).toBe(String(a! * b!));
  expect(quizStatus()).toBe('Score: 1 of 1');
  expect(document.getElementById('status')!.textContent).toContain('sender\'s quiz questions and answers');
  click('reset-values');
  expect(quizButton().textContent).toBe('Start');
});

it('hides Include my quiz answers for documents without a quiz, and starts quizzes fresh from damaged state (#318)', async () => {
  localStorage.setItem('active-md.playground.source.v1', '```calc\ninput x = 2\n```\n\n:input[x]');
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('edit'));
  await waitForRender();
  expect(document.getElementById('share-quiz-label')!.hidden).toBe(true);
  vi.resetModules();
  document.documentElement.innerHTML = readFileSync(new NodeURL('../index.html', import.meta.url), 'utf8');
  const { encodeDocument } = await import('../src/share');
  const text = '```calc\ninput a = 3\n```\n\n:::question{type=number}\nWhat is 4a?\n\n:answer[4 * a]\n:::\n\n::quiz-submit[Check]\n';
  // Well-formed but from another document: the runtime drops it.
  history.replaceState(null, '', '/' + await encodeDocument(text, undefined, { version: 1, groups: [{ group: 'x', fingerprint: 'v3-0', status: 'checked', inputs: [], responses: [] }] }));
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('view'));
  await waitForRender();
  expect(document.querySelector('button.active-quiz-check')!.textContent).toBe('Start');
  expect(document.getElementById('status')!.textContent).toContain('quiz answers could not be restored');
});

it('keeps Include my values across Edit/View on unchanged source, and clears it for new source (#352)', async () => {
  const text = '```calc\ninput x = 2 in 1..10\ny = x * 10\n```\n\n:input[x] :value[y]';
  localStorage.setItem('active-md.playground.source.v1', text);
  const writes: string[] = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { writes.push(t); } } });
  vi.stubGlobal('confirm', () => true);
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('edit'));
  await waitForRender();
  const click = (id: string) => document.getElementById(id)!.click();
  const box = document.getElementById('share-values') as HTMLInputElement;
  const control = () => document.querySelector<HTMLInputElement>('[data-active-input="x"]')!;
  click('mode-view'); await waitForRender();
  box.checked = true;
  click('mode-edit'); click('mode-view'); await waitForRender();
  expect(box.checked).toBe(true);

  // Typing new source clears the box: a link from it carries no values until it is ticked again.
  click('mode-edit');
  const source = document.getElementById('source') as HTMLTextAreaElement;
  source.value = text + '\n\nAnother document'; source.dispatchEvent(new Event('input'));
  expect(box.checked).toBe(false);
  click('mode-view'); await waitForRender();
  control().value = '7'; control().dispatchEvent(new Event('input'));
  const { decodeShare } = await import('../src/share');
  click('share');
  await vi.waitFor(() => expect(writes).toHaveLength(1));
  expect((await decodeShare(new URL(writes[0]!).hash))?.inputs).toBeUndefined();
  box.checked = true;
  click('share');
  await vi.waitFor(() => expect(writes).toHaveLength(2));
  expect((await decodeShare(new URL(writes[1]!).hash))?.inputs).toEqual(new Map([['x', 7]]));

  // Replacing the source with an example in place clears it too.
  const picker = document.getElementById('examples') as HTMLSelectElement;
  picker.value = 'compound-interest';
  picker.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(document.getElementById('status')!.textContent).toBe('Example loaded.'));
  expect(box.checked).toBe(false);
});

it('round-trips sequences, selections and records through remount, reload, Edit sharing and reset', async () => {
  const text = '```calc\ninput trades = [1]\ninput p = {x:1,pos:{y:2}}\ninput picks = [1,2]\n```\n\n' +
    '::button[Buy]{apply="{trades:[3,1,3],p:{x:5,pos:{y:6}},picks:[]}"}\n\n' +
    ':::select[Choose]{input=picks size=2 multiple}\n::option[One]{value=1}\n::option[Two]{value=2}\n:::\n\n' +
    ':value[sum(trades)] :value[p.x] :value[p.pos.y] :value[len(picks)]';
  localStorage.setItem('active-md.playground.source.v1', text);
  const writes: string[] = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { writes.push(t); } } });
  const click = (id: string) => document.getElementById(id)!.click();
  const outputs = () => [...document.querySelectorAll('output')].map(o => o.textContent);
  const reload = async (hash = '') => {
    vi.resetModules();
    document.documentElement.innerHTML = readFileSync(new NodeURL('../index.html', import.meta.url), 'utf8');
    history.replaceState(null, '', '/' + hash);
    await import('../src/main');
    await vi.waitFor(() => expect(document.body.dataset.mode).toBe(hash ? 'view' : 'edit'));
    await waitForRender();
  };
  await reload();
  click('mode-view'); await waitForRender();
  document.querySelector<HTMLButtonElement>('button.active-apply')!.click();
  expect(outputs()).toEqual(['7', '5', '6', '0']);
  click('mode-edit'); click('mode-view'); await waitForRender();
  expect(outputs()).toEqual(['7', '5', '6', '0']);
  await reload();
  click('mode-view'); await waitForRender();
  expect(outputs()).toEqual(['7', '5', '6', '0']);
  await reload();
  (document.getElementById('share-values') as HTMLInputElement).checked = true;
  click('share');
  await vi.waitFor(() => expect(writes).toHaveLength(1));
  const link = new URL(writes[0]!).hash;
  expect(link).toContain('&s=');
  expect(document.getElementById('status')!.textContent).toContain('includes your current values');
  const { decodeShare } = await import('../src/share');
  expect(Object.fromEntries((await decodeShare(link))!.inputs!)).toEqual({ trades: [3,1,3], picks: [], p: {x:5,pos:{y:6}} });
  localStorage.clear();
  await reload(link);
  expect(outputs()).toEqual(['7', '5', '6', '0']);
  click('reset-values');
  expect(outputs()).toEqual(['1', '1', '2', '2']);
  expect(localStorage.getItem('active-md.playground.inputs.v1:draft')).toBeNull();
});

it('restores valid peers when a shared selection has lost an option or a record changed shape', async () => {
  const { encodeDocument } = await import('../src/share');
  const text = '```calc\ninput flag = 0\ninput picks = [1]\ninput p = {x:3}\ninput lots = []\n```\n\n' +
    ':::checkbox[Choices]{input=picks}\n::option[One]{value=1}\n::option[Two]{value=2}\n:::\n\n' +
    ':value[flag] :value[picks[0]] :value[p.x] :value[len(lots)]';
  const values = new Map<string, import('@vchernoy/calc').InputValue>([
    ['flag', 1], ['picks', [3]], ['p', { y: 4 }], ['lots', [2, 2, 1]],
  ]);
  history.replaceState(null, '', '/' + await encodeDocument(text, values));
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('view'));
  await waitForRender();
  expect([...document.querySelectorAll('output')].map(o => o.textContent)).toEqual(['1', '1', '3', '3']);
  expect(document.getElementById('status')!.textContent).toContain('picks, p');
});

it('restores repeated lots with nested arrays and skips only values outside declared sizes', async () => {
  const { encodeDocument } = await import('../src/share');
  const text = '```calc\ninput lots = [] in array[..3] of {fund: 1..2, trades: array[2] of number}\n' +
    'input matrix = [] in array[..2] of array[2] of number\n' +
    'amount = sum(for lot in lots do sum(lot.trades))\n```\n\n' +
    ':value[len(lots)] :value[amount] :value[len(matrix)]';
  const values = new Map<string, import('@vchernoy/calc').InputValue>([
    ['lots', [{fund: 2, trades: [5, 3]}, {fund: 2, trades: [5, 3]}]],
    ['matrix', [[1, 2], [3]]],
  ]);
  history.replaceState(null, '', '/' + await encodeDocument(text, values));
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('view'));
  await waitForRender();
  const outputs = () => Array.from(document.querySelectorAll('output'), el => el.textContent);
  expect(outputs()).toEqual(['2', '16', '0']);
  expect(document.getElementById('status')!.textContent).toContain('matrix');
  document.getElementById('reset-values')!.click();
  expect(outputs()).toEqual(['0', '0', '0']);
});

it('Share with your AI copies the page the reader sees, in View only, and never the link or the source (#639)', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { language: 'en-US', clipboard: { writeText } });
  localStorage.setItem('active-md.playground.source.v1', loan);
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('edit'));
  await waitForRender();
  const button = document.getElementById('share-ai')!;
  expect(button.hidden).toBe(true);
  document.getElementById('mode-view')!.click(); await waitForRender();
  expect(button.hidden).toBe(false);
  const years = document.querySelector<HTMLInputElement>('[data-active-input="years"]')!;
  years.value = '20'; years.dispatchEvent(new Event('input'));
  button.click();
  expect(writeText.mock.calls).toEqual([[loanText]]);
  await vi.waitFor(() => expect(document.getElementById('status')!.textContent).toBe('Copied. Paste it into your AI chat.'));
  expect(location.hash).toBe('');
  document.getElementById('mode-edit')!.click();
  expect(button.hidden).toBe(true);
});

it('keeps what the reader types while a shared link is being read, and drops the link from the address', async () => {
  const share = await import('../src/share');
  const hash = await share.encodeDocument('# Shared');
  let read!: (link: { text: string }) => void;
  vi.doMock('../src/share', () => ({ ...share, decodeShare: () => new Promise(resolve => { read = resolve; }) }));
  try {
    history.replaceState(null, '', '/' + hash);
    await import('../src/main');
    const source = document.getElementById('source') as HTMLTextAreaElement;
    source.value = '# Mine'; source.dispatchEvent(new Event('input'));
    expect(location.hash).toBe('');
    read({ text: '# Shared' });
    await new Promise(done => setTimeout(done, 20));
    expect(source.value).toBe('# Mine');
    expect(localStorage.getItem('active-md.playground.source.v1')).toBe('# Mine');
  } finally { vi.doUnmock('../src/share'); }
});

it('shows no page that works when the reader goes back to Edit before the text is rendered', async () => {
  localStorage.setItem('active-md.playground.source.v1', '```calc\ninput x = 2\n```\n\n:input[x]');
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBe('edit'));
  await waitForRender();
  // View and the check in Edit ask for the same text, so they get the same answer.
  document.getElementById('mode-view')!.click();
  document.getElementById('mode-edit')!.click();
  await waitForRender();
  expect((document.getElementById('share-ai') as HTMLButtonElement).disabled).toBe(true);
  expect(document.getElementById('doc')!.inert).toBe(true);
  expect(document.querySelector('[data-active-input="x"]')).toBeNull();
});
