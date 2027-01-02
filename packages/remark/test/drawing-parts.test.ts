import { describe, expect, it } from 'vitest';
import { drawingSvg, isDrawing, type Drawing, type Shape } from '../src/drawing.js';
import { numberLine, type Mark } from '../src/numberline-drawing.js';
import { ticksOf } from '../src/numberline-ticks.js';
import { shapeDrawing } from '../src/shape-drawing.js';
import { shapeProblem, shapeText } from '../src/shape-sizes.js';

const auto = { kind: 'auto' } as const;

describe('a drawing from JSON', () => {
  const text = { tag: 'text', cls: 'active-x', a: { x: 1, y: 1 }, text: 'a', anchor: 'end' };
  const polygon = { tag: 'polygon', cls: 'active-x active-y', a: {}, points: [1, 2, 3, 4] };
  const valid = (shape: unknown) => isDrawing({ box: [10, 10], shapes: [shape] });

  it('can have every known shape', () => {
    expect([text, { ...text, anchor: undefined }, polygon, { tag: 'rect', cls: 'active-x', a: {} }, { ...polygon, points: Array(16).fill(0) }].map(valid)).toEqual([true, true, true, true, true]);
    expect(isDrawing({ box: [10, 10], shapes: Array(600).fill(text) })).toBe(true);
  });

  it.each<[string, unknown]>([
    ['nothing', null], ['a number', 5], ['no tag', { cls: 'active-x', a: {} }], ['the name of a method as tag', { tag: 'toString', cls: 'active-x', a: {} }],
    ['no class', { tag: 'rect', a: {} }], ['no attributes', { tag: 'rect', cls: 'active-x' }], ['an attribute of another tag', { tag: 'rect', cls: 'active-x', a: { cx: 1 } }],
    ['text as an attribute', { tag: 'rect', cls: 'active-x', a: { x: '1' } }], ['a polygon without points', { ...polygon, points: undefined }], ['too many points', { ...polygon, points: Array(17).fill(0) }],
    ['a point that is no number', { ...polygon, points: [1, NaN] }], ['text without a text', { ...text, text: undefined }], ['an unknown anchor', { ...text, anchor: 'left' }],
  ])('can\'t have %s as a shape', (_, shape) => { expect(valid(shape)).toBe(false); });

  it.each<[string, unknown]>([
    ['null', null], ['text', 'x'], ['no box', { shapes: [] }], ['a box of three numbers', { box: [1, 1, 1], shapes: [] }], ['a flat box', { box: [1, 0], shapes: [] }],
    ['an endless box', { box: [1, Infinity], shapes: [] }], ['no shapes', { box: [1, 1] }], ['shapes that are no list', { box: [1, 1], shapes: {} }],
  ])('is not %s', (_, drawing) => { expect(isDrawing(drawing)).toBe(false); });

  it('becomes an SVG with coordinates of two decimals', () => {
    const shapes: Shape[] = [{ tag: 'line', cls: 'active-a', a: { x1: 1.005, y1: -0.001, x2: 2.126, y2: 3 } }, { ...polygon, points: [1.234, 2] } as Shape, { ...text, text: '<' } as Shape];
    expect(drawingSvg({ box: [10.126, 5], shapes }, 'active-svg')).toBe('<svg class="active-svg" viewBox="0 0 10.13 5" aria-hidden="true" focusable="false">'
      + '<line class="active-a" x1="1" y1="0" x2="2.13" y2="3"></line><polygon class="active-x active-y" points="1.23 2"></polygon><text class="active-x" x="1" y="1" text-anchor="end">&lt;</text></svg>');
  });
});

describe('the drawing of a number line', () => {
  const marks = (...list: Mark[]) => numberLine(0, 10, [], list, auto).shapes.slice(1);

  it('has the axis, then the ticks with their numbers', () => {
    expect(numberLine(-10, 10, [0], [], { kind: 'fixed', digits: 1 }, 'de-DE')).toEqual({ box: [100, 11], shapes: [
      { tag: 'line', cls: 'active-numberline-axis', a: { x1: 5, y1: 4, x2: 95, y2: 4 } },
      { tag: 'line', cls: 'active-numberline-tick', a: { x1: 50, y1: 2.5, x2: 50, y2: 5.5 } },
      { tag: 'text', cls: 'active-numberline-number', a: { x: 50, y: 9.5 }, text: '0,0', anchor: 'middle' },
    ] });
  });

  it('draws the points over the ranges, each kind in source order', () => {
    const drawn = marks({ kind: 'point', value: 5, color: 1 }, { kind: 'range', from: 1, to: 2, color: 8 }, { kind: 'point', value: 0, color: 2 }, { kind: 'range', from: 3, to: 4, color: 7 });
    expect(drawn.map(s => s.cls)).toEqual(['active-numberline-range active-chart-c8', 'active-numberline-range active-chart-c7', 'active-numberline-point active-chart-c1', 'active-numberline-point active-chart-c2']);
    expect(drawn[2]!.a).toEqual({ cx: 50, cy: 4, r: 1.6 });
  });

  it('keeps an empty range visible', () => {
    expect(marks({ kind: 'range', from: 5, to: 5, color: 8 })[0]!.a).toEqual({ x: 50, y: 2.8, width: 0.4, height: 2.4 });
  });

  it('marks what is beyond either end, but not what is at it', () => {
    const outside = (...list: Mark[]) => marks(...list).map(s => s.cls.endsWith(' active-numberline-outside'));
    expect(outside({ kind: 'point', value: 0, color: 1 }, { kind: 'point', value: 10, color: 1 }, { kind: 'point', value: -1, color: 1 }, { kind: 'point', value: 11, color: 1 })).toEqual([false, false, true, true]);
    expect(outside({ kind: 'range', from: 10, to: 0, color: 8 }, { kind: 'range', from: 5, to: -1, color: 8 }, { kind: 'range', from: 5, to: 11, color: 8 })).toEqual([false, true, true]);
  });
});

it('has at most 50 ticks', () => {
  expect(ticksOf(1, 50, 1)).toHaveLength(50);
  expect(ticksOf(0, 50, 1)).toBeNull();
  expect(ticksOf(0, 1, 5e-324)).toBeNull();
  // A step that doesn't reach an end, and a decimal one that would miss it by a rounding error.
  expect(ticksOf(0.5, 3.5, 1)).toEqual([1, 2, 3]);
  expect(ticksOf(0, 0.6, 0.2)).toEqual([0, 0.2, 0.4, 0.6]);
});

describe('the drawing of a shape', () => {
  const rounded = (d: Drawing) => JSON.parse(JSON.stringify(d.shapes, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 100) / 100 || 0 : v))) as Shape[];
  const label = (text: string, x: number, y: number, anchor = 'middle') => ({ tag: 'text', cls: 'active-shape-label', a: { x, y }, text, anchor });

  it('is a disc with its radius', () => {
    expect(shapeDrawing('circle', [7], ['r'])).toEqual({ box: [100, 70], shapes: [
      { tag: 'circle', cls: 'active-shape-fill', a: { cx: 50, cy: 35, r: 25 } },
      { tag: 'line', cls: 'active-shape-line', a: { x1: 50, y1: 35, x2: 75, y2: 35 } },
      { tag: 'circle', cls: 'active-shape-dot', a: { cx: 50, cy: 35, r: 0.8 } },
      label('r', 62.5, 33),
    ] });
  });

  it('is a rectangle as large as the box allows, with the width below and the height at the right', () => {
    expect(rounded(shapeDrawing('rect', [40, 10], ['w', 'h']))).toEqual([{ tag: 'rect', cls: 'active-shape-fill', a: { x: 10, y: 25, width: 80, height: 20 } }, label('w', 50, 50), label('h', 92, 36.2, 'start')]);
    expect(rounded(shapeDrawing('rect', [1, 2], ['w', 'h']))[0]!.a).toEqual({ x: 37.5, y: 10, width: 25, height: 50 });
  });

  it('is a triangle with a name outside each side, and a mark only in a right angle', () => {
    const right = rounded(shapeDrawing('triangle', [4, 3, 90], ['a', 'b', 'c']));
    expect(right[0]).toEqual({ tag: 'polygon', cls: 'active-shape-fill', a: {}, points: [16.67, 60, 83.33, 60, 16.67, 10] });
    expect(right.slice(1, 4)).toEqual([label('a', 51.39, 65.58, 'start'), label('b', 14.33, 33.12, 'end'), label('c', 52, 32.5, 'start')]);
    expect(right.slice(4)).toEqual([
      { tag: 'line', cls: 'active-shape-mark', a: { x1: 20.67, y1: 60, x2: 20.67, y2: 56 } },
      { tag: 'line', cls: 'active-shape-mark', a: { x1: 20.67, y1: 56, x2: 16.67, y2: 56 } },
    ]);
    expect(shapeDrawing('triangle', [4, 3, 89.999], ['a', 'b', 'c']).shapes).toHaveLength(4);
    // B is at the right and C at the left, so the third side is above. A name that is more beside a side than above it is at its height.
    const wide = shapeDrawing('triangle', [1, 1, 150], ['a', 'b', 'c']).shapes;
    expect(wide.slice(1).map(s => s.anchor)).toEqual(['start', 'end', 'middle']);
    const [, ay, , , , cy] = wide[0]!.points!, height = (ay! + cy!) / 2;
    expect(wide[2]!.a.y).toBeGreaterThan(height);
  });

  it('is a triangle of any size, however flat', () => {
    const names = ['a', 'b', 'c'];
    expect(shapeDrawing('triangle', [3 * 2 ** -900, 4 * 2 ** -900, 60], names)).toEqual(shapeDrawing('triangle', [3, 4, 60], names));
    // C is on side a, whose midpoint is the centroid.
    expect(isDrawing(shapeDrawing('triangle', [1, 0.5, 5e-324], names))).toBe(true);
  });
});

it('checks the sizes of a shape in order, and the angle only against 0 and 180', () => {
  expect(shapeProblem('triangle', [1, -2, 200])).toBe('b must be greater than 0 (got -2)');
  expect(shapeProblem('triangle', [1, 2, 0])).toBe('angle must be between 0 and 180 degrees (got 0)');
  expect(shapeProblem('triangle', [1, 2, NaN])).toBe('angle must be a finite number');
  expect(shapeProblem('rect', [1, 200])).toBeUndefined();
  expect(shapeText('rect', [2, 3], ['w', 'h'], auto)).toBe('w = 2, h = 3');
});
