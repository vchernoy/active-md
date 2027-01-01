import { expect, it } from 'vitest';
import { createReport } from '../src/resolve-report.js';
import { at, num } from './resolving.js';

it('keeps errors and warnings in order, and goes back to a mark', () => {
  const report = createReport();
  report.warn(at(1), 'first');
  const mark = report.mark();
  report.warn(at(2), 'second');
  expect(report.failedSince(mark)).toBe(false);
  expect(report.fail(at(3), 'wrong', at(0))).toEqual({ t: 'unknown', expr: num(0) });
  expect(report.failedSince(mark)).toBe(true);
  expect(report.problems).toEqual([{ severity: 'error', span: at(3), message: 'wrong' }]);
  report.rewind(mark);
  expect([report.problems, report.warnings.map(d => d.message)]).toEqual([[], ['first']]);
});
