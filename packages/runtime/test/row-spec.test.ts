// @vitest-environment jsdom
import { MAX_ROWS } from '@vchernoy/remark-active/generator';
import { expect, it } from 'vitest';
import { rowSpec, rowsSpec } from '../src/row-spec.js';

function figure(attributes: Record<string, string>): HTMLElement {
  const el = document.createElement('figure');
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(`data-active-row-${name}`, value);
  return el;
}

it('reads a generator of rows, or a list of them', () => {
  expect(rowSpec(figure({ from: '{n: 1}', next: '{n: n + 1}', until: 'n > 9', limit: '12', every: '3' })))
    .toEqual({ from: '{n: 1}', next: '{n: n + 1}', until: 'n > 9', limit: 12, every: 3 });
  expect(rowSpec(figure({ rows: 'plans', limit: '5' }))).toEqual({ rows: 'plans', limit: 5, every: 1 });
  expect(rowSpec(figure({ from: 'start', rows: 'plans', limit: '5' }))).toEqual({ from: 'start', rows: 'plans', limit: 5, every: 1 });
});

it.each([
  ['no source', { limit: '5' }],
  ['from without next', { from: 'a', limit: '5' }],
  ['next together with rows', { next: 'b', rows: 'c', limit: '5' }],
  ['no limit', { rows: 'c' }],
  ['a limit of 0', { rows: 'c', limit: '0' }],
  ['a fractional limit', { rows: 'c', limit: '1.5' }],
  ['a limit past the maximum', { rows: 'c', limit: String(MAX_ROWS + 1) }],
  ['every past the limit', { rows: 'c', limit: '5', every: '6' }],
])('refuses attributes that do not fit: %s', (_, attributes) => {
  expect(rowSpec(figure(attributes))).toBeUndefined();
});

it('adds the cells and the end condition to what calc compiles', () => {
  const spec = rowSpec(figure({ from: 'a', next: 'b', until: 'done', limit: '5' }))!;
  expect(rowsSpec(spec, ['x', 'y'])).toEqual({ from: 'a', next: 'b', until: 'done', cells: ['x', 'y'] });
});
