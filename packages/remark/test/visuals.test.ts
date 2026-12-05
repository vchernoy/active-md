import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { gridFilled, isDrawing, numberLine, shapeDrawing, shapeProblem, shapeText, thirdSide, ticksOf, drawingSvg } from '../src/visuals.js';
import { renderActive } from '../src/index.js';

const calc = '```calc\ninput guess = 0.4 in 0..1\nfrac = 3/8\ninput a = 3 in 0..100\ninput b = 4 in 0..100\nrain = 30\n```\n\n';
const render = (md: string, untrusted = false) => renderActive(calc + md, { locale: 'en-US', ...(untrusted ? { untrusted: true } : {}) });
const doc = (html: string) => new JSDOM(html).window.document;
const errors = (md: string) => render(md).messages.filter(m => m.severity === 'error').map(m => m.message);

/* Layout */

it('puts ticks on multiples of the step, or only at the ends', () => {
  expect(ticksOf(0, 1)).toEqual([0, 1]);
  expect(ticksOf(0, 1, 0.25)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  expect(ticksOf(-1, 1.1, 0.5)).toEqual([-1, -0.5, 0, 0.5, 1]);
  expect(ticksOf(0, 0.3, 0.1)).toEqual([0, 0.1, 0.2, 0.3]);
  expect(ticksOf(0, 100, 1)).toBeNull();
});

it('clamps points outside the line to its ends and marks them', () => {
  const d = numberLine(0, 10, [0, 10], [{ kind: 'point', value: 20, color: 2 }, { kind: 'range', from: 8, to: 2, color: 8 }], { kind: 'auto' });
  const point = d.shapes.find(s => s.tag === 'circle')!;
  expect(point.a.cx).toBe(95);
  expect(point.cls).toContain('active-numberline-outside');
  const range = d.shapes.find(s => s.tag === 'rect')!;
  expect(range.a.x).toBeCloseTo(23);
  expect(range.a.width).toBeCloseTo(54);
  expect(isDrawing(d)).toBe(true);
});

it('computes the third side of a triangle and checks sizes', () => {
  expect(thirdSide(3, 4, 90)).toBeCloseTo(5);
  expect(thirdSide(1, 1, 60)).toBeCloseTo(1);
  expect(thirdSide(1e200, 1e200, 60)).toBeCloseTo(1e200, -190);
  expect(shapeProblem('triangle', [3, 4, 180])).toMatch(/angle must be between 0 and 180/);
  expect(shapeProblem('rect', [3, 0])).toBe('height must be greater than 0 (got 0)');
  expect(shapeProblem('circle', [Infinity])).toBe('r must be a finite number');
  expect(shapeProblem('triangle', [3, 4, 90])).toBeUndefined();
  expect(shapeText('triangle', [3, 4, 90], ['a', 'b', 'c'], { kind: 'auto' })).toBe('a = 3, b = 4, c = 5, angle 90°');
});

it('fits every shape into its box, even very thin ones', () => {
  for (const [kind, args] of [['triangle', [1e-6, 1e6, 1]], ['rect', [1e9, 1]], ['circle', [1e-300]]] as const) {
    const d = shapeDrawing(kind, args, kind === 'triangle' ? ['a', 'b', 'c'] : kind === 'rect' ? ['w', 'h'] : ['r']);
    expect(isDrawing(d)).toBe(true);
  }
});

it('rounds and clamps grid counts', () => {
  expect(gridFilled(29.6, 100)).toBe(30);
  expect(gridFilled(-3, 100)).toBe(0);
  expect(gridFilled(500, 100)).toBe(100);
  expect(gridFilled(NaN, 100)).toBe('filled must be a finite number');
});

it('rejects drawings with unknown tags, attributes, classes or text', () => {
  const ok = { box: [10, 10], shapes: [{ tag: 'text', cls: 'active-x', a: { x: 1, y: 1 }, text: '0.5' }] };
  expect(isDrawing(ok)).toBe(true);
  expect(isDrawing({ ...ok, shapes: [{ tag: 'script', cls: 'active-x', a: {} }] })).toBe(false);
  expect(isDrawing({ ...ok, shapes: [{ tag: 'rect', cls: 'active-x', a: { onclick: 1 } }] })).toBe(false);
  expect(isDrawing({ ...ok, shapes: [{ tag: 'rect', cls: 'evil', a: {} }] })).toBe(false);
  expect(isDrawing({ ...ok, shapes: [{ tag: 'rect', cls: 'active-x" onload="x', a: {} }] })).toBe(false);
  expect(isDrawing({ ...ok, shapes: [{ tag: 'text', cls: 'active-x', a: { x: 1, y: 1 }, text: '<b>' }] })).toBe(false);
  expect(isDrawing({ ...ok, shapes: [{ tag: 'rect', cls: 'active-x', a: { x: Infinity } }] })).toBe(false);
  expect(isDrawing({ box: [10, 10], shapes: Array.from({ length: 601 }, () => ({ tag: 'rect', cls: 'active-x', a: {} })) })).toBe(false);
  expect(drawingSvg(ok as never, 'active-svg')).toBe('<svg class="active-svg" viewBox="0 0 10 10" aria-hidden="true" focusable="false"><text class="active-x" x="1" y="1" text-anchor="middle">0.5</text></svg>');
});

/* Number lines (#167) */

const LINE = ':::numberline[Fractions]{min=0 max=1 ticks=0.25}\n::point[Your guess]{value=guess}\n::point[3/8]{value=frac color=6}\n::range[Off by]{from="min(guess, frac)" to="max(guess, frac)"}\n:::\n';

it('renders a number line with an SVG and a list of the marks', () => {
  const r = render(LINE);
  expect(r.messages).toEqual([]);
  const d = doc(r.html);
  const fig = d.querySelector('figure.active-numberline')!;
  expect(fig.querySelector('figcaption')!.textContent).toBe('Fractions');
  expect(fig.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  expect([...fig.querySelectorAll('svg text')].map(t => t.textContent)).toEqual(['0', '0.25', '0.5', '0.75', '1']);
  expect(fig.querySelector('[data-active-svg]')).toBeNull();
  const list = fig.querySelector('ul')!;
  expect(list.getAttribute('aria-label')).toBe('Number line: Fractions');
  expect([...list.querySelectorAll('li')].map(li => li.textContent)).toEqual(['Your guess0.4', '3/80.375', 'Off by0.375 to 0.4']);
  expect([...list.querySelectorAll('li')].map(li => li.getAttribute('data-active-color'))).toEqual(['1', '6', '8']);
  expect(fig.querySelectorAll('circle.active-numberline-point')).toHaveLength(2);
});

it('keeps the number line drawing in untrusted (sanitized) documents', () => {
  const d = doc(render(LINE, true).html);
  expect(d.querySelectorAll('figure.active-numberline circle')).toHaveLength(2);
  expect(d.querySelector('figure.active-numberline li')!.getAttribute('data-active-point')).toBe('guess');
});

it('reports number line errors with positions', () => {
  expect(errors(':::numberline[N]{min=1 max=0}\n::point[x]{value=1}\n:::\n')).toEqual(['min must be less than max (got 1 and 0)']);
  expect(errors(':::numberline[N]{min=0}\n::point[x]{value=1}\n:::\n')).toEqual(['numberline needs min= and max=']);
  expect(errors(':::numberline[N]{min=0 max=1000 ticks=1}\n::point[x]{value=1}\n:::\n')).toEqual(['ticks gives more than 50 ticks; use a larger step']);
  expect(errors(':::numberline{min=0 max=1}\n::point[x]{value=1}\n:::\n')[0]).toMatch(/nonempty bracket title/);
  expect(errors(':::numberline[N]{min=0 max=1}\n:::\n')).toEqual(['numberline needs 1 to 24 points or ranges']);
  expect(errors(':::numberline[N]{min=0 max=1}\n::bar[x]{value=1}\n:::\n')[0]).toMatch(/children must be ::point/);
  expect(errors(':::numberline[N]{min=0 max=1 step=2}\n::point[x]{value=1}\n:::\n')).toEqual(['numberline accepts only min, max, ticks and format']);
  expect(errors(':::numberline[N]{min=guess max=1}\n::point[x]{value=1}\n:::\n')[0]).toMatch(/min/);
  const r = render(':::numberline[N]{min=0 max=1}\n::point[Ok]{value=1}\n::point[Bad]{value="1/(guess-guess)"}\n:::\n');
  expect(r.messages.map(m => [m.message, m.line])).toEqual([['point "Bad": division by zero', 11]]);
  const d = doc(r.html);
  expect([...d.querySelectorAll('.active-chart-share')].map(s => s.textContent)).toEqual(['', '⚠ division by zero']);
  expect(d.querySelector('svg')).toBeNull();
});

/* Meters (#168) */

it('renders a native meter with its value as text', () => {
  const r = render('::meter[Score]{value=guess low=0.3 high=0.8 optimum=1 format=percent}\n\nInline :meter[Fuel]{value=frac max=2}.');
  expect(r.messages).toEqual([]);
  const d = doc(r.html);
  const m = d.querySelector('div.active-meter meter')!;
  expect([m.getAttribute('min'), m.getAttribute('max'), m.getAttribute('low'), m.getAttribute('high'), m.getAttribute('optimum'), m.getAttribute('value')]).toEqual(['0', '1', '0.3', '0.8', '1', '0.4']);
  expect(m.getAttribute('aria-label')).toBe('Score');
  expect(d.querySelector('div.active-meter .active-meter-value')!.textContent).toBe('40%');
  expect(d.querySelector('p span.active-meter meter')!.getAttribute('max')).toBe('2');
  expect(doc(render('::meter[S]{value=guess}', true).html).querySelector('meter')!.getAttribute('value')).toBe('0.4');
});

it('reports meter errors', () => {
  expect(errors('::meter[S]{value=guess min=1 max=1}')).toEqual(['min must be less than max (got 1 and 1)']);
  expect(errors('::meter[S]{value=guess low=2}')).toEqual(['low must be between min and max']);
  expect(errors('::meter[S]{value=guess low=0.8 high=0.2}')).toEqual(['low must not be greater than high']);
  expect(errors('::meter[S]{}')).toEqual(['meter value needs a calc expression']);
  expect(errors('::meter{value=guess}')[0]).toMatch(/nonempty bracket label/);
  expect(errors('::meter[S]{value=guess color=2}')[0]).toMatch(/accepts only/);
  expect(errors('::meter[S]{value=nope}')).toEqual(['meter value: unknown name "nope"']);
  const r = render('::meter[S]{value="1/(guess-guess)"}');
  expect(r.messages[0]).toMatchObject({ message: 'meter "S": division by zero', line: 9 });
  expect(doc(r.html).querySelector('meter')!.hasAttribute('value')).toBe(false);
});

/* Grids (#169) */

it('renders a grid of cells with the count as text', () => {
  const r = render('::grid[Chance of rain]{total=20 filled=rain/5 columns=5 color=3}');
  expect(r.messages).toEqual([]);
  const d = doc(r.html);
  const cells = d.querySelectorAll('.active-grid-cell');
  expect(cells).toHaveLength(20);
  expect(d.querySelectorAll('.active-grid-on')).toHaveLength(6);
  expect(cells[0]!.className).toContain('active-chart-c3');
  expect(d.querySelector('.active-grid-cells')!.className).toContain('active-grid-cols-5');
  expect(d.querySelector('.active-grid-cells')!.getAttribute('aria-hidden')).toBe('true');
  expect(d.querySelector('.active-grid-text')!.textContent).toBe('6 of 20');
  expect(doc(render('::grid[G]{total=4 filled=2}', true).html).querySelectorAll('.active-grid-on')).toHaveLength(2);
});

it('reports grid errors', () => {
  expect(errors('::grid[G]{total=401 filled=1}')).toEqual(['total must be a whole number from 1 to 400']);
  expect(errors('::grid[G]{total=2.5 filled=1}')).toEqual(['total must be a whole number from 1 to 400']);
  expect(errors('::grid[G]{filled=1}')).toEqual(['grid needs total= (a whole number from 1 to 400)']);
  expect(errors('::grid[G]{total=10 filled=1 columns=21}')).toEqual(['columns must be a whole number from 1 to 20']);
  expect(errors('::grid[G]{total=10 filled=1 color=9}')[0]).toMatch(/grid color/);
  expect(errors('::grid[G]{total=10}')).toEqual(['grid filled needs a calc expression']);
  expect(errors('::grid[G]{total=10 filled="1/(a-a)"}')).toEqual(['grid "G": division by zero']);
});

/* Tone (#170) */

it('adds a tone class from good and bad conditions; bad wins', () => {
  const tone = (attrs: string) => doc(render(`:value[guess]{${attrs}}`).html).querySelector('output')!.className;
  expect(tone('good="guess < 0.5"')).toBe('active-value active-tone-good');
  expect(tone('bad="guess < 0.5"')).toBe('active-value active-tone-bad');
  expect(tone('good="guess < 0.5" bad="guess > 0.3"')).toBe('active-value active-tone-bad');
  expect(tone('good="guess > 0.5" bad="guess > 0.9"')).toBe('active-value');
  const out = doc(render(':value[guess]{good="guess < 0.5"}', true).html).querySelector('output')!;
  expect([out.className, out.getAttribute('data-active-good')]).toEqual(['active-value active-tone-good', 'guess < 0.5']);
});

it('reports tone condition errors without a tone', () => {
  expect(errors(':value[guess]{good="nope > 1"}')).toEqual(['value good: unknown name "nope"']);
  const r = render(':value[guess]{bad="1/(a-a) > 0"}');
  expect(r.messages.map(m => m.message)).toEqual(['value bad: division by zero']);
  expect(doc(r.html).querySelector('output')!.className).toBe('active-value');
});

/* Shapes (#171) */

it('draws a right triangle with names and the computed side', () => {
  const r = render('::triangle[Right triangle]{a=a b=b}');
  expect(r.messages).toEqual([]);
  const d = doc(r.html);
  expect([...d.querySelectorAll('svg text')].map(t => t.textContent)).toEqual(['a', 'b', 'c']);
  expect(d.querySelectorAll('.active-shape-mark')).toHaveLength(2);
  expect(d.querySelector('.active-shape-text')!.textContent).toBe('a = 3, b = 4, c = 5, angle 90°');
  expect(d.querySelector('figure')!.getAttribute('data-active-args')).toBe('["a","b","90"]');
});

it('draws rectangles and circles with custom names and formats', () => {
  const d = doc(render('::rect[Room]{width=a height=b labels="w, h" format=fixed:1}\n\n::circle[Disk]{r=a labels=radius}', true).html);
  expect(d.querySelectorAll('svg')).toHaveLength(2);
  expect([...d.querySelectorAll('.active-shape-text')].map(p => p.textContent)).toEqual(['w = 3.0, h = 4.0', 'radius = 3']);
  expect(doc(render('::triangle[T]{a=a b=b angle=60}').html).querySelector('.active-shape-mark')).toBeNull();
});

it('reports shape errors', () => {
  expect(errors('::triangle[T]{a=a}')).toEqual(['triangle b needs a calc expression']);
  expect(errors('::rect[R]{width=a height=b depth=1}')[0]).toMatch(/rect accepts only width, height, labels and format/);
  expect(errors('::circle{r=1}')[0]).toMatch(/nonempty bracket title/);
  expect(errors('::rect[R]{width=a height=b labels="w"}')[0]).toMatch(/labels needs 2 comma-separated names/);
  expect(errors('::rect[R]{width=a height=b labels="w, <b>"}')[0]).toMatch(/labels needs 2/);
  expect(errors('::triangle[T]{a=a b=b angle=200}')).toEqual(['triangle "T": angle must be between 0 and 180 degrees (got 200)']);
  const r = render('::circle[C]{r="a - 3"}');
  expect(r.messages[0]).toMatchObject({ message: 'circle "C": r must be greater than 0 (got 0)', line: 9 });
  const d = doc(r.html);
  expect(d.querySelector('svg')).toBeNull();
  expect(d.querySelector('.active-shape-text')!.textContent).toBe('⚠ r must be greater than 0 (got 0)');
});

it('does not compute hidden visuals', () => {
  const r = render(':::when[a > 10]\n::grid[G]{total=4 filled="1/(a-a)"}\n\n::circle[C]{r="a - 3"}\n:::\n');
  expect(r.messages).toEqual([]);
});
