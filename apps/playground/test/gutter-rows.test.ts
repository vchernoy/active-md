// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { LineMark } from '../src/gutter-content';
import { drawGutterRows } from '../src/gutter-rows';

const layout = { width: 300, height: 200, lineHeight: 22, font: '14px monospace' };
const lines = [{ number: 9, top: -10, height: 22 }, { number: 10, top: 12, height: 66 }, { number: 11, top: 78, height: 0 }];
const marks = new Map<number, LineMark>([[10, { severity: 'error', count: 2 }], [99, { severity: 'warning', count: 1 }]]);
const draw = (numbers: boolean, shown: ReadonlyMap<number, LineMark>) => {
  const layer = document.createElement('div');
  layer.innerHTML = '<i>old</i>';
  drawGutterRows(layer, lines, { numbers, marks: shown }, layout);
  return layer;
};

it('covers the visible part of the editor in its font', () => {
  expect(draw(true, new Map()).style).toMatchObject({ width: '300px', height: '200px', font: '14px monospace' });
});

it('draws a numbered row for every line, at least one line high, and marks the lines with problems', () => {
  expect(draw(true, marks).innerHTML).toBe(
    '<div class="source-line" data-line="9" style="top: -10px; height: 22px;"><span class="source-line-number">9</span></div>' +
    '<div class="source-line" data-line="10" data-severity="error" data-count="2" style="top: 12px; height: 66px;"><span class="source-line-number">10</span></div>' +
    '<div class="source-line" data-line="11" style="top: 78px; height: 22px;"><span class="source-line-number">11</span></div>');
});

it('draws only the lines with problems when numbers are off', () => {
  expect(draw(false, marks).innerHTML).toBe('<div class="source-line" data-line="10" data-severity="error" data-count="2" style="top: 12px; height: 66px;"></div>');
  expect(draw(false, new Map()).childNodes).toHaveLength(0);
});
