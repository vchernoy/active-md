// @vitest-environment jsdom
import { URL as NodeURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import { installRenderWorker, waitForRender } from './render-fixture';

const html = readFileSync(new NodeURL('../index.html', import.meta.url), 'utf8');
const DRAFT = 'active-md.playground.source.v1';
const text = '```calc\ninput x = 2 in 1..10\ny = x * 10\n```\n\n:input[x] :value[y]';

beforeEach(() => {
  installRenderWorker();
  localStorage.clear();
  history.replaceState(null, '', '/');
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});

/** Open the Playground as a fresh page load at `url`, past the start page (home.test.ts); localStorage carries over like a reload. */
async function open(url = '/?playground'): Promise<void> {
  vi.resetModules();
  history.replaceState(null, '', url);
  document.documentElement.innerHTML = html;
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode).toBeDefined());
  await waitForRender();
}
const click = (id: string) => document.getElementById(id)!.click();
const control = (name: string) => document.querySelector<HTMLInputElement>(`[data-active-input="${name}"]`)!;
function setControl(name: string, value: string): void {
  control(name).value = value;
  control(name).dispatchEvent(new Event('input'));
}
async function view(): Promise<void> {
  if (document.body.dataset.mode !== 'view') click('mode-view');
  await waitForRender();
}
function pick(id: string): void {
  const picker = document.getElementById('examples') as HTMLSelectElement;
  picker.value = id;
  picker.dispatchEvent(new Event('change'));
}

it('offers every bundled example after the placeholder, in one labelled group per index heading', async () => {
  const { EXAMPLES } = await import('../src/examples');
  await open();
  const picker = document.getElementById('examples') as HTMLSelectElement;
  const options = [...picker.options].map(o => [o.value, o.text]);
  expect(options).toEqual([['', 'Choose…'], ...EXAMPLES.map(e => [e.id, e.label])]);
  expect(options[1]).toEqual(['api-throughput', 'How long will it take to fetch 1 million records?']);
  const groups = [...picker.querySelectorAll('optgroup')];
  expect(groups.map(g => g.label)).toEqual(['Tech', 'Finance', 'Math and science', 'Toy examples', 'Controls and syntax']);
  expect([...groups[1]!.querySelectorAll('option')].map(o => o.value)).toEqual(['compound-interest', 'savings-years', 'stacked-bars', 'fees-over-time', 'compare-fees', 'linked-allocation', 'etf-portfolio', 'lot-editor', 'etf-lots', 'portfolio-builder', 'plan-labels', 'asset-allocation', 'investment-scenarios', 'loan-payment', 'mortgage-modules', 'compare-offers', 'real-growth', 'loan-schedule', 'tax-brackets', 'loan-flow', 'portfolio-pie']);
});

it('restores reader values after reload until Reset values, without touching source', async () => {
  localStorage.setItem(DRAFT, text);
  await open(); await view();
  setControl('x', '7');
  expect(document.querySelector('output')!.textContent).toBe('70');
  await open(); await view();
  expect(control('x').value).toBe('7');
  expect(document.querySelector('output')!.textContent).toBe('70');
  expect(localStorage.getItem(DRAFT)).toBe(text);
  click('reset-values');
  expect(control('x').value).toBe('2');
  await open(); await view();
  expect(control('x').value).toBe('2');
});

it('ignores saved values after the source changes, and values the schema no longer accepts', async () => {
  localStorage.setItem(DRAFT, text);
  await open(); await view();
  setControl('x', '7');
  // Same text, but the saved value is now out of range (as after a schema change with an identical fingerprint).
  const saved = JSON.parse(localStorage.getItem('active-md.playground.inputs.v1:draft')!);
  localStorage.setItem('active-md.playground.inputs.v1:draft', JSON.stringify({ ...saved, inputs: { x: 99, gone: 1, bad: 'text' } }));
  await open(); await view();
  expect(control('x').value).toBe('2');
  setControl('x', '7');
  localStorage.setItem(DRAFT, text.replace('in 1..10', 'in 1..20'));
  await open(); await view();
  expect(control('x').value).toBe('2');
  localStorage.setItem('active-md.playground.inputs.v1:draft', '{not json');
  await open(); await view();
  expect(control('x').value).toBe('2');
});

it('editing source forgets saved values', async () => {
  localStorage.setItem(DRAFT, text);
  await open(); await view();
  setControl('x', '7');
  click('mode-edit');
  const source = document.getElementById('source') as HTMLTextAreaElement;
  source.value = text; // an edit event, even back to the same text, starts from authored defaults
  source.dispatchEvent(new Event('input'));
  await open(); await view();
  expect(control('x').value).toBe('2');
});

it('keeps named examples isolated from each other and from the draft', async () => {
  await open('/?example=queue-recovery');
  setControl('capacity', '300');
  await open('/?example=api-rate-limit');
  setControl('concurrency', '4');
  await open('/?playground');
  expect(control('years').value).toBe('10');
  await open('/?example=queue-recovery');
  expect(control('capacity').value).toBe('300');
  expect(control('arrivals').value).toBe('100');
  await open('/demo/');
  expect(control('concurrency').value).toBe('4');
  click('reset-values');
  await open('/?example=api-rate-limit');
  expect(control('concurrency').value).toBe('1');
  await open('/?example=queue-recovery');
  expect(control('capacity').value).toBe('300');
  expect(localStorage.getItem(DRAFT)).toBeNull();
});

it('the default example replaces the draft after confirmation and resets reader values', async () => {
  localStorage.setItem(DRAFT, text);
  await open(); await view();
  setControl('x', '7');
  const confirm = vi.fn(() => false);
  vi.stubGlobal('confirm', confirm);
  pick('compound-interest');
  expect(confirm).toHaveBeenCalledOnce();
  expect(localStorage.getItem(DRAFT)).toBe(text);
  expect(control('x').value).toBe('7');
  confirm.mockReturnValue(true);
  pick('compound-interest');
  await waitForRender();
  expect(control('years').value).toBe('10');
  expect(localStorage.getItem(DRAFT)).toContain('# Compound interest');
  expect((document.getElementById('examples') as HTMLSelectElement).value).toBe('');
  expect(localStorage.getItem('active-md.playground.inputs.v1:draft')).toBeNull();
});
