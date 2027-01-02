import { expect, it } from 'vitest';
import { CODE_HIGHLIGHT_LIMITS as LIMITS, VIEWPORT_HIGHLIGHT_LIMITS as VIEWPORT } from '@vchernoy/remark-active/highlight';
import { createHighlightBudget } from '../src/highlight-budget.js';

it('allows a number of attempts, whatever comes of them', () => {
  const budget = createHighlightBudget();
  for (let i = 1; i < VIEWPORT.attempts; i++) budget.spendAttempt(1);
  expect(budget.workSpent()).toBe(false);
  budget.spendAttempt(1);
  expect(budget.workSpent()).toBe(true);
  expect(budget.spent()).toBe(true);
});

it('admits a block up to the last byte', () => {
  const budget = createHighlightBudget();
  budget.spendAttempt(VIEWPORT.bytes - 10);
  expect([budget.admits(10), budget.admits(11), budget.workSpent()]).toEqual([true, false, false]);
  budget.spendAttempt(10);
  expect([budget.admits(1), budget.workSpent()]).toEqual([false, true]);
});

it('has room up to the last node', () => {
  const budget = createHighlightBudget();
  budget.spendNodes(VIEWPORT.domNodes - 2);
  expect([budget.hasRoom(2), budget.hasRoom(3), budget.workSpent()]).toEqual([true, false, false]);
  budget.spendNodes(2);
  expect(budget.workSpent()).toBe(true);
});

it('allows a number of bursts; the last one may still send blocks', () => {
  const budget = createHighlightBudget();
  for (let i = 1; i < VIEWPORT.bursts; i++) budget.startBurst();
  expect(budget.spent()).toBe(false);
  budget.startBurst();
  expect([budget.spent(), budget.workSpent()]).toEqual([true, false]);
});

it('gives a burst its full time, or what is left of the time for the document', () => {
  const budget = createHighlightBudget();
  expect(budget.startBurst()).toBe(LIMITS.documentMs);
  budget.endBurst(VIEWPORT.activeMs - 100);
  expect(budget.spent()).toBe(false);
  expect(budget.startBurst()).toBe(100);
  budget.endBurst(100);
  expect([budget.spent(), budget.workSpent()]).toEqual([true, false]);
});
