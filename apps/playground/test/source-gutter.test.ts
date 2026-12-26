import { expect, it } from 'vitest';
import { diagnosticLineMarks } from '../src/source-gutter';
it('combines positioned diagnostics on one logical line, prioritizes errors and omits invalid locations', () => {
  expect([...diagnosticLineMarks(5, [
    { line: 2, severity: 'warning', message: 'a' },
    { line: 2, column: 999, severity: 'error', message: 'b' },
    { line: 2, column: 2, severity: 'warning', message: 'c' },
    { line: 5, severity: 'warning', message: 'd' },
    { line: 6, severity: 'error', message: 'outside' },
    { line: 1, column: 0, severity: 'error', message: 'invalid column' },
    { severity: 'error', message: 'no location' },
    { line: 1.5, severity: 'error', message: 'fractional line' },
  ])]).toEqual([[2, { count: 3, severity: 'error' }], [5, { count: 1, severity: 'warning' }]]);
});
