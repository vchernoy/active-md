// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { CodeBlock } from '../src/highlight-blocks.js';
import { createWaitingBlocks } from '../src/highlight-waiting.js';
import { codeBlocks } from './highlight-fakes.js';

afterEach(() => { document.body.replaceChildren(); });

function list(usable: (block: CodeBlock) => boolean = () => true) {
  const blocks = codeBlocks('a\n', 'b\n', 'c\n');
  const forget = vi.fn();
  const waiting = createWaitingBlocks(blocks, { usable, forget });
  const [a, b, c] = blocks as [CodeBlock, CodeBlock, CodeBlock];
  return { a, b, c, waiting, forget };
}

it('chooses the first block near the viewport in document order, not in the order of arrival', () => {
  const { a, b, c, waiting, forget } = list();
  expect(waiting.next()).toBeUndefined();
  waiting.moved(c.code, true);
  waiting.moved(b.code, true);
  expect(waiting.next()).toBe(b);
  expect(waiting.next()).toBe(b);
  waiting.moved(b.code, false);
  expect(waiting.next()).toBe(c);
  waiting.moved(a.code, true);
  expect(waiting.next()).toBe(a);
  expect(forget).not.toHaveBeenCalled();
});

it('never gives a block again that was taken, also when it comes back before its reply', () => {
  const { a, waiting, forget } = list();
  waiting.moved(a.code, true);
  waiting.take(a);
  expect(waiting.next()).toBeUndefined();
  waiting.moved(a.code, false);
  waiting.moved(a.code, true);
  expect(waiting.next()).toBeUndefined();
  expect(forget).not.toHaveBeenCalled();
  waiting.release(a);
  expect(forget.mock.calls).toEqual([[a.code]]);
  waiting.moved(a.code, true);
  expect(waiting.next()).toBeUndefined();
  expect(waiting.isEmpty()).toBe(false);
});

it('drops the blocks near the viewport that cannot be colored any more, and only looks as far as it must', () => {
  const usable = vi.fn((block: CodeBlock) => block.source === 'b\n');
  const { a, b, c, waiting, forget } = list(usable);
  for (const block of [a, b, c]) waiting.moved(block.code, true);
  expect(waiting.next()).toBe(b);
  expect(forget.mock.calls).toEqual([[a.code]]);
  expect(usable.mock.calls).toEqual([[a], [b]]);
  waiting.take(b);
  expect(waiting.isEmpty()).toBe(false);
  expect(waiting.next()).toBeUndefined();
  expect(waiting.isEmpty()).toBe(true);
});

it('does not ask about blocks that are away from the viewport', () => {
  const { a, b, waiting, forget } = list(block => block.source === 'b\n');
  waiting.moved(b.code, true);
  expect(waiting.next()).toBe(b);
  expect(forget).not.toHaveBeenCalled();
  waiting.moved(a.code, true);
  expect(waiting.next()).toBe(b);
  expect(forget.mock.calls).toEqual([[a.code]]);
});

it('is empty once cleared, and ignores elements that it does not have', () => {
  const { a, waiting } = list();
  waiting.moved(document.body, true);
  expect(waiting.next()).toBeUndefined();
  waiting.moved(a.code, true);
  waiting.clear();
  waiting.moved(a.code, true);
  expect(waiting.next()).toBeUndefined();
  expect(waiting.isEmpty()).toBe(true);
});
