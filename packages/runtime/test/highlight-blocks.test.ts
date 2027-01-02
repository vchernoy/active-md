// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { findCodeBlocks, stillPlain, type CodeBlock } from '../src/highlight-blocks.js';
import { codeBlocks } from './highlight-fakes.js';

afterEach(() => { document.body.replaceChildren(); });

const found = (blocks: readonly CodeBlock[], maxBlocks = 100, maxBytes = 1000) => findCodeBlocks(blocks[0]!.root, maxBlocks, maxBytes);

describe('finding the blocks', () => {
  it('keeps document order, with the text and its size in bytes', () => {
    const made = codeBlocks('a = 1\n', 'é\n');
    made[1]!.code.className = 'language-py';
    expect(found(made)).toEqual({ blocks: made, bytes: 9 });
  });

  it('skips blocks without the marker or the class, with markup or nothing inside, and too long ones', () => {
    const made = codeBlocks('marker\n', 'class\n', 'markup\n', 'empty\n', 'long\n', 'good\n');
    made[0]!.code.removeAttribute('data-active-highlight');
    made[1]!.code.className = 'language-js';
    made[2]!.code.append(document.createElement('b'));
    made[3]!.code.replaceChildren();
    made[4]!.code.textContent = 'x'.repeat(193);
    expect(found(made).blocks).toEqual([made[5]]);
  });

  it('stops at the number of blocks, but leaves out only the block that would exceed the bytes', () => {
    const made = codeBlocks('12345\n', '123456789\n', '123\n', '1\n');
    expect(found(made, 2).blocks).toEqual(made.slice(0, 2));
    expect(found(made, 100, 10)).toEqual({ blocks: [made[0], made[2]], bytes: 10 });
  });

  it('finds nothing in a root that is not on the page', () => {
    const made = codeBlocks('a\n');
    (made[0]!.root as Element).remove();
    expect(found(made)).toEqual({ blocks: [], bytes: 0 });
  });
});

it.each<[string, (block: CodeBlock) => void]>([
  ['its text changed', ({ text }) => { text.nodeValue = 'b\n'; }],
  ['its text was replaced by an equal one', ({ code }) => { code.textContent = 'a\n'; }],
  ['it was colored', ({ code }) => { code.append(document.createElement('span')); }],
  ['its marker is gone', ({ code }) => { code.removeAttribute('data-active-highlight'); }],
  ['its language changed', ({ code }) => { code.className = 'language-js'; }],
  ['it left the page', ({ code }) => { code.remove(); }],
  ['it moved out of its root', ({ code }) => { document.body.append(code); }],
])('a block is no longer as it was found when %s', (_, change) => {
  const [block] = codeBlocks('a\n');
  expect(stillPlain(block!)).toBe(true);
  change(block!);
  expect(stillPlain(block!)).toBe(false);
});
