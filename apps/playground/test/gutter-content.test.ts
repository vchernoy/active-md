import type { RenderMessage } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { createGutterState } from '../src/gutter-content';

const error = (line: number): RenderMessage => ({ line, severity: 'error', message: 'x' });
const nothing = { unavailable: false, numbers: false, digits: 2, marks: new Map(), lines: undefined };

it('shows nothing without numbers and problems', () => {
  expect(createGutterState().contentOf('a\nb', false)).toEqual(nothing);
});

it('gives the start of every line when numbers are wanted, also for an empty text and a trailing line break', () => {
  const state = createGutterState();
  expect(state.contentOf('', true)).toEqual({ ...nothing, numbers: true, lines: { text: '', starts: [0] } });
  expect(state.contentOf('a\n😀\n', true)).toEqual({ ...nothing, numbers: true, lines: { text: 'a\n😀\n', starts: [0, 2, 5] } });
});

it('keeps two digits for short texts and counts them for longer ones', () => {
  const state = createGutterState();
  expect([1, 9, 10, 99, 100, 1000].map(count => state.contentOf('\n'.repeat(count - 1), true).digits)).toEqual([2, 2, 2, 2, 3, 4]);
});

it('marks the lines of problems without numbers', () => {
  const state = createGutterState();
  state.setProblems('a\nb', [error(2), error(2)]);
  expect(state.contentOf('a\nb', false)).toEqual({ ...nothing,
    marks: new Map([[2, { severity: 'error', count: 2 }]]), lines: { text: 'a\nb', starts: [0, 2] } });
});

it('ignores problems of another text, problems without a line in this text, and problems that were cleared', () => {
  const state = createGutterState();
  state.setProblems('a\nb', [error(2)]);
  expect(state.contentOf('\na\nb', false)).toEqual(nothing);
  expect(state.contentOf('\na\nb', true).marks.size).toBe(0);
  expect(state.contentOf('a\nb', false).marks.size).toBe(1);
  state.setProblems('a\nb', [error(3)]);
  expect(state.contentOf('a\nb', false)).toEqual(nothing);
  state.setProblems('a\nb', [error(1)]);
  state.clearProblems();
  expect(state.contentOf('a\nb', false)).toEqual(nothing);
});

it('gives the same lines for as long as the text is the same', () => {
  const state = createGutterState();
  const { lines } = state.contentOf('a\nb', true);
  state.setProblems('a\nb', [error(1)]);
  expect(state.contentOf(['a', 'b'].join('\n'), false).lines).toBe(lines);
  state.contentOf('a', true);
  expect(state.contentOf('a\nb', true).lines).not.toBe(lines);
});

it.each([
  ['200,000 characters', 'x'.repeat(200_000), 1],
  ['20,000 lines', '\n'.repeat(19_999), 20_000],
])('supports %s', (_, text, count) => {
  const content = createGutterState().contentOf(text, true);
  expect(content).toMatchObject({ unavailable: false, numbers: true });
  expect(content.lines?.starts).toHaveLength(count);
});

it.each([
  ['200,001 characters', 'x'.repeat(200_001), 2],
  ['20,001 lines', '\n'.repeat(20_000), 5],
])('draws nothing for %s, and says so only if there was something to show', (_, text, digits) => {
  const state = createGutterState();
  const unavailable = { ...nothing, unavailable: true, digits };
  expect(state.contentOf(text, false)).toEqual({ ...nothing, digits });
  expect(state.contentOf(text, true)).toEqual(unavailable);
  state.setProblems(text, []);
  expect(state.contentOf(text, false).unavailable).toBe(false);
  state.setProblems(text, [error(1)]);
  expect(state.contentOf(text, false)).toEqual(unavailable);
  state.setProblems('other', [error(1)]);
  expect(state.contentOf(text, false).unavailable).toBe(false);
});
