import { DEFAULT_LIMITS } from '@vchernoy/calc';
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

/** One render's step limit (#661): each heavy value stays under `maxSteps`, and there are many of them. */
const FULL = 'the page took too many steps (limit 5000)';
const limits = { ...DEFAULT_LIMITS, maxSteps: 2000, maxPageSteps: 5000 };
const calc = '```calc\ninput n = 200 in 0..5000\nxs = range(1, n)\nlight = n + 1\n```\n\n';
const heavy = (i: number) => `:value[sum(range(1, n)) + sum(range(1, n)) + ${i}]\n\n`;
const many = Array.from({ length: 12 }, (_, i) => heavy(i)).join('');
const outputs = (html: string) => [...html.matchAll(/<output[^>]*>([^<]*)<\/output>/g)].map(m => m[1]!);

describe('one render has a step limit of its own (#661)', () => {
  it('shows an error in place of each value past the limit, in document order', () => {
    const { html, messages } = renderActive(calc + many, { limits });
    const shown = outputs(html);
    const first = shown.findIndex(t => t.includes('⚠'));
    expect(first).toBeGreaterThan(1);
    expect(shown.slice(0, first)).toEqual(Array.from({ length: first }, (_, i) => String(40_200 + i).replace(/(\d{3})$/, ',$1')));
    expect(shown.slice(first)).toEqual(shown.slice(first).map(() => `⚠ ${FULL}`));
    expect(messages).toHaveLength(shown.length - first);
    expect(messages.every(m => m.severity === 'warning' && m.message === FULL)).toBe(true);
  });

  it('covers charts and generated tables, and keeps the names of the document', () => {
    const rest = ':::table[T]{rows="xs" limit=5}\n::col[A]{value=row}\n:::\n\n:::bars[B]\n::bar[One]{value="sum(range(1, n))"}\n:::\n\n:value[light]\n';
    const { html } = renderActive(calc + many + rest, { limits });
    expect(html.slice(html.indexOf('active-table'))).toContain(FULL);
    expect(html.slice(html.indexOf('active-bars'))).toContain(FULL);
    // A name's own value was computed with the definitions, not by this value.
    expect(outputs(html).at(-1)).toBe('201');
  });

  it('starts again for the next render', () => {
    const once = renderActive(calc + heavy(0), { limits }).html;
    renderActive(calc + many, { limits });
    expect(renderActive(calc + heavy(0), { limits }).html).toBe(once);
    expect(once).not.toContain('⚠');
  });

  it('renders 200 values that each take the most steps in the time of about ten', () => {
    // Every level calls the one before twice, so each value runs out of its own million steps.
    let fns = 'input q = 1 in 0..9\nfn k0(x) x + q\n';
    for (let i = 1; i <= 40; i++) fns += `fn k${i}(x) k${i - 1}(x) + k${i - 1}(x + 1)\n`;
    const page = '```calc\n' + fns + '```\n\n' + Array.from({ length: 200 }, (_, i) => `:value[k40(${i})]\n\n`).join('');
    const { html } = renderActive(page);
    const own = html.match(/the calculation took too many steps \(limit 1000000\)/g)?.length ?? 0;
    const whole = html.match(/the page took too many steps \(limit 10000000\)/g)?.length ?? 0;
    expect(own + whole).toBe(200);
    expect(own).toBeLessThanOrEqual(10);
    expect(own).toBeGreaterThan(5);
  }, 30_000);
});
