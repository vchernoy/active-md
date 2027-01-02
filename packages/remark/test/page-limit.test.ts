import { expect, it } from 'vitest';
import { PageLimit } from '../src/page-limit.js';

it('counts what the blocks of a page take, up to the limit', () => {
  const cells = new PageLimit(10, 'cells');
  expect([cells.take(4), cells.take(6), cells.take(0)]).toEqual([undefined, undefined, undefined]);
  expect(cells.take(1)).toBe('document exceeds 10 cells in total');
});

it('counts nothing for a block that is refused, so that a smaller one still fits', () => {
  const cells = new PageLimit(10, 'cells');
  expect([cells.take(8), cells.take(3, 'table'), cells.take(2)]).toEqual([undefined, 'document exceeds 10 cells in total (this table can show 3)', undefined]);
});
