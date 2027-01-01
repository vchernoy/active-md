// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createMathQueue } from '../src/math-queue.js';

const element = (html = 'old') => { const el = document.createElement('span'); el.innerHTML = html; return el; };
const katex = { renderToString: (source: string) => `[${source}]` };

describe('the formula queue', () => {
  it('loads KaTeX for the first formula, once, and renders in order', async () => {
    const load = vi.fn(async () => katex);
    const queue = createMathQueue(load, undefined);
    expect(load).not.toHaveBeenCalled();
    const el = element();
    queue.render(el, 'a', false);
    queue.render(el, 'b', false);
    await queue.settled();
    expect(el.innerHTML).toContain('[b]');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('leaves the page alone once stopped, also for formulas already asked for', async () => {
    const queue = createMathQueue(async () => katex, undefined);
    const el = element();
    queue.render(el, 'a', false);
    queue.stop();
    await queue.settled();
    expect(el.innerHTML).toBe('old');
  });

  it('skips a formula inside a branch that was hidden meanwhile', async () => {
    const queue = createMathQueue(async () => katex, undefined);
    const branch = document.createElement('div');
    branch.dataset.activeWhen = 'on';
    const el = element();
    branch.append(el);
    queue.render(el, 'a', false);
    branch.hidden = true;
    await queue.settled();
    expect(el.innerHTML).toBe('old');
  });

  it('keeps the last rendering when KaTeX cannot be loaded', async () => {
    const queue = createMathQueue(async () => { throw new Error('offline'); }, undefined);
    const el = element();
    queue.render(el, 'a', false);
    await expect(queue.settled()).resolves.toBeUndefined();
    expect(el.innerHTML).toBe('old');
  });
});
