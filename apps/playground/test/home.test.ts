// @vitest-environment jsdom
import { URL as NodeURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { EXAMPLES, findExample } from '../src/examples';
import { FEATURED, LIVE_SOURCE } from '../src/home';
import { installRenderWorker, waitForRender } from './render-fixture';

const html = readFileSync(new NodeURL('../index.html', import.meta.url), 'utf8');
const DRAFT = 'active-md.playground.source.v1';
const INPUTS = 'active-md.playground.inputs.v1:draft';

beforeEach(() => {
  installRenderWorker();
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});

/** Load the page at `url` and say what it shows. */
async function open(url: string): Promise<'home' | 'edit' | 'view'> {
  vi.resetModules();
  history.replaceState(null, '', url);
  document.documentElement.innerHTML = html;
  await import('../src/main');
  await vi.waitFor(() => expect(document.body.dataset.mode ?? document.querySelector('main.home')).toBeTruthy());
  if (document.body.dataset.mode) await waitForRender();
  expect(document.body.classList.contains('starting')).toBe(false);
  return document.querySelector('main.home') ? 'home' : document.body.dataset.mode as 'edit' | 'view';
}

it('shows the start page only to a visit that brings nothing with it', async () => {
  expect(await open('/')).toBe('home');
  expect(await open('/?utm=x#try')).toBe('home');
  expect(await open('/?playground')).toBe('view');
  expect(await open('/?playground=edit')).toBe('edit');
  expect(await open('/?example=queue-recovery')).toBe('view');
  expect(await open('/?example=unknown')).toBe('view');
  expect(await open('/demo/')).toBe('view');
  // A damaged share link explains itself in the Playground.
  expect(await open('/#doc=!!!')).toBe('view');
  expect(document.getElementById('status')!.textContent).toContain('damaged');
  localStorage.setItem(INPUTS, '{}');
  expect(await open('/')).toBe('view');
  localStorage.setItem(DRAFT, '# Mine');
  expect(await open('/')).toBe('edit');
});

it('opens on request over a saved draft, keeps the draft and offers to continue it', async () => {
  localStorage.setItem(DRAFT, '# Mine');
  expect(await open('/?home')).toBe('home');
  const write = document.getElementById('home-write') as HTMLAnchorElement;
  expect(write.textContent).toBe('Continue your document');
  expect(write.getAttribute('href')).toBe('/?playground=edit');
  expect(await open('/?playground=edit')).toBe('edit');
  expect(document.getElementById('status')!.textContent).toBe('');
  expect((document.getElementById('source') as HTMLTextAreaElement).value).toBe('# Mine');
});

it('says that Write your own starts from an example, until the first edit', async () => {
  expect(await open('/?playground=edit')).toBe('edit');
  const status = document.getElementById('status')!;
  expect(status.textContent).toContain('This is an example to start from.');
  const source = document.getElementById('source') as HTMLTextAreaElement;
  source.value = '# Mine';
  source.dispatchEvent(new Event('input'));
  expect(status.textContent).toBe('');
  expect(await open('/?example=queue-recovery&playground=edit')).toBe('view');
  expect(document.getElementById('status')!.textContent).toContain('Demo edits stay in this tab.');
});

it('has a live calculation that renders cleanly, updates and saves nothing', async () => {
  expect(renderActive(LIVE_SOURCE).messages).toEqual([]);
  await open('/');
  const live = document.getElementById('home-live')!;
  expect(live.querySelector('.active-doc > p')!.textContent).toBe('After 10 years you have $21,589.25');
  expect(live.querySelector('.active-bars-key')!.textContent).toMatch(/Deposit 46\.3%.*Interest 53\.7%/);
  // Screen readers get the bar's parts and total as money, not as raw numbers.
  expect(live.querySelector('.active-bars-list')!.textContent).toContain('11,589.25');
  expect(live.textContent).not.toMatch(/\.\d{3,}/);
  const years = live.querySelector<HTMLInputElement>('[data-active-input="years"]')!;
  years.value = '20';
  years.dispatchEvent(new Event('input'));
  expect(live.querySelector('.active-doc > p')!.textContent).toBe('After 20 years you have $46,609.57');
  expect(localStorage.length).toBe(0);
});

it('leads to every bundled example exactly once, cards first in each group', async () => {
  for (const { id } of FEATURED) expect(findExample(id)?.id).toBe(id);
  await open('/');
  const links = [...document.querySelectorAll<HTMLAnchorElement>('#home-groups a')];
  expect(links.map(a => a.getAttribute('href')).sort()).toEqual(EXAMPLES.map(({ id }) => `/?example=${id}`).sort());
  const cards = [...document.querySelectorAll<HTMLAnchorElement>('a.home-card')];
  expect(cards.map(a => a.getAttribute('href'))).toEqual(FEATURED.map(({ id }) => `/?example=${id}`));
  for (const [i, card] of cards.entries()) {
    expect(card.querySelector('strong')!.textContent).toBe(findExample(FEATURED[i]!.id)!.label);
    expect(card.querySelector('svg')!.childElementCount).toBeGreaterThan(0);
  }
  expect([...document.querySelectorAll('#home-groups h3')].map(h => h.textContent)).toEqual([...new Set(EXAMPLES.map(e => e.group))]);

  const finance = [...document.querySelectorAll('.home-group')].find(g => g.querySelector('h3')!.textContent === 'Finance')!;
  const toggle = finance.querySelector('button')!;
  const rest = document.getElementById(toggle.getAttribute('aria-controls')!)!;
  expect(toggle.textContent).toBe(`All ${EXAMPLES.filter(e => e.group === 'Finance').length}`);
  expect(rest.hidden).toBe(true);
  toggle.click();
  expect(rest.hidden).toBe(false);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  toggle.click();
  expect(rest.hidden).toBe(true);
});
