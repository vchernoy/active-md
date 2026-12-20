import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { expect, it } from 'vitest';
import { EXAMPLES } from '../src/examples';

it('keeps the static gallery aligned with the bundled examples under the Pages base path', () => {
  const html = readFileSync(new URL('../public/gallery.html', import.meta.url), 'utf8');
  const base = 'https://vchernoy.xyz/active-md/';
  const { document } = new JSDOM(html, { url: base + 'gallery.html' }).window;
  expect(document.querySelector('script')).toBeNull();
  const cards = Array.from(document.querySelectorAll('article'));
  expect(cards).toHaveLength(8);
  const ids = cards.map(card => {
    const link = card.querySelector('h2 a') as HTMLAnchorElement;
    const id = new URL(link.href).searchParams.get('example');
    const example = EXAMPLES.find(e => e.id === id);
    expect(example).toBeDefined();
    expect(link.textContent).toBe(example!.label);
    expect(link.href).toBe(base + '?example=' + id);
    expect(card.querySelector('article > a')?.getAttribute('href'))
      .toBe('https://github.com/vchernoy/active-md/blob/main/examples/' + id + '.md');
    return id;
  });
  expect(ids).toEqual(['api-throughput', 'fees-over-time', 'percent-quiz', 'etf-portfolio', 'lot-editor', 'mortgage-modules', 'compare-offers', 'real-growth']);
});
