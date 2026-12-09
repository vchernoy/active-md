// @vitest-environment jsdom
import { URL as NodeURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { Blob as NodeBlob } from 'node:buffer';
import { beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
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
  const click = (id: string) => document.getElementById(id)!.click();
  const control = () => document.querySelector<HTMLInputElement>('[data-active-input="x"]')!;
  click('mode-view');
  control().value = '5'; control().dispatchEvent(new Event('input'));
  expect(document.querySelector('output')!.textContent).toBe('8');
  click('mode-edit'); click('mode-view');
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
  click('mode-view');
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
  const box = document.getElementById('share-values') as HTMLInputElement;
  expect(box.checked).toBe(false);
  document.getElementById('mode-view')!.click();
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
  document.getElementById('mode-view')!.click();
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
  document.getElementById('mode-view')!.click();
  const control = document.querySelector<HTMLInputElement>('[data-active-input="x"]')!;
  control.value = '6'; control.dispatchEvent(new Event('input'));
  (document.getElementById('share-values') as HTMLInputElement).checked = true;
  document.getElementById('share')!.click();
  await vi.waitFor(() => expect(writes).toHaveLength(1));
  const { decodeShare } = await import('../src/share');
  expect((await decodeShare(new URL(writes[0]!).hash))?.inputs).toEqual(new Map([['x', 6]]));
});
