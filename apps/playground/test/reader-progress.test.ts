import type { Mounted } from '@vchernoy/active-runtime';
import { expect, it } from 'vitest';
import { createReaderProgress, type ReaderProgress } from '../src/reader-progress';

const inputs = new Map([['x', 1]]);
const quiz = { version: 1, groups: [] };
const page = { session: { allInputValues: () => inputs }, quizState: () => quiz } as unknown as Mounted;
const read = (progress: ReaderProgress) => [progress.inputs(), progress.quiz(), progress.unaccepted()];

it('starts empty, keeps what a page had and forgets it', () => {
  const progress = createReaderProgress();
  expect(read(progress)).toEqual([undefined, undefined, false]);
  progress.keep(page);
  expect(read(progress)).toEqual([inputs, quiz, false]);
  progress.forget();
  expect(read(progress)).toEqual([undefined, undefined, false]);
});

it('marks what a link carried until a page accepts it', () => {
  const progress = createReaderProgress();
  progress.keep(page);
  progress.takeFromLink(undefined, quiz);
  expect(read(progress)).toEqual([undefined, quiz, true]);
  progress.accept();
  expect(read(progress)).toEqual([undefined, quiz, false]);
  progress.takeFromLink(inputs, undefined);
  expect(read(progress)).toEqual([inputs, undefined, true]);
  progress.forget();
  expect(read(progress)).toEqual([undefined, undefined, false]);
});

it('has nothing to accept from a link without values and quiz', () => {
  const progress = createReaderProgress();
  progress.takeFromLink(undefined, undefined);
  expect(progress.unaccepted()).toBe(false);
  progress.takeFromLink(new Map(), undefined); // the sender shared an empty set of values
  expect(progress.unaccepted()).toBe(true);
});
