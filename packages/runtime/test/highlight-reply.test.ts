// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { applyReply, color, segmentsFor } from '../src/highlight-reply.js';
import { codeBlocks, isColored, selectCode } from './highlight-fakes.js';

afterEach(() => { document.getSelection()!.removeAllRanges(); document.body.replaceChildren(); });

const budget = (room = true) => ({ hasRoom: vi.fn(() => room), spendNodes: vi.fn() });
const good = { segments: [['keyword', 'if'], [null, ' x\n']], ready: undefined };

it('takes the colors only from a valid reply for the text that is still there', () => {
  const [block] = codeBlocks('if x\n');
  expect(segmentsFor(block!, good)).toBe(good.segments);
  for (const reply of [
    { ...good, ready: true },
    { ...good, segments: null },
    { ...good, segments: undefined },
    { ...good, segments: [['keyword', 'if']] },
    { ...good, segments: [['script', 'if x\n']] },
  ]) expect(segmentsFor(block!, reply)).toBeUndefined();
  block!.text.nodeValue = 'if y\n';
  expect(segmentsFor(block!, good)).toBeUndefined();
});

it('colors with spans and texts, and leaves a selected block alone', () => {
  const [block, selected] = codeBlocks('if x\n', 'if x\n');
  selectCode(selected!);
  expect(color(block!.code, [['keyword', 'if'], [null, ' <b>\n']])).toBe(true);
  expect(block!.code.innerHTML).toBe('<span class="active-code-keyword">if</span> &lt;b&gt;\n');
  expect(color(selected!.code, [['keyword', 'if x\n']])).toBe(false);
  expect(selected!.code.firstChild).toBe(selected!.text);
});

it('spends the nodes that it inserts: one for a text, two for a colored text', () => {
  const [block] = codeBlocks('if x\n');
  const spent = budget();
  expect(applyReply(block!, good, spent)).toBe(true);
  expect(isColored(block!)).toBe(true);
  expect(spent.hasRoom).toHaveBeenCalledWith(3);
  expect(spent.spendNodes.mock.calls).toEqual([[3]]);
});

it('says when the page has no room, and leaves the block plain', () => {
  const [block] = codeBlocks('if x\n');
  const full = budget(false);
  expect(applyReply(block!, good, full)).toBe(false);
  expect(isColored(block!)).toBe(false);
  expect(full.spendNodes).not.toHaveBeenCalled();
});

it('spends nothing for a bad reply, not even when the page is full, or for a selected block', () => {
  const [block] = codeBlocks('if x\n');
  const spent = budget(false);
  expect(applyReply(block!, { ...good, segments: null }, spent)).toBe(true);
  expect(spent.hasRoom).not.toHaveBeenCalled();
  selectCode(block!);
  const open = budget();
  expect(applyReply(block!, good, open)).toBe(true);
  expect(open.spendNodes).not.toHaveBeenCalled();
  expect(isColored(block!)).toBe(false);
});
