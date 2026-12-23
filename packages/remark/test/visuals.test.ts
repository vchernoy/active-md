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
  expect(ticksOf(0.1, 0.2, 1)).toEqual([0.1, 0.2]);
  // Near 1e16 an index step of 1 doesn't change a double: the loop must still end.
  expect(ticksOf(1e16, 10000000000000002, 1)).toEqual([1e16]);
  expect(ticksOf(0, 1e308, 1e307)).toHaveLength(11);
});

it('writes the ticks of a compact number line in one notation (#408)', () => {
  const texts = (max: number, ticks: number[]) => numberLine(0, max, ticks, [], { kind: 'compact', digits: 2 }, 'en-US').shapes.filter(s => s.tag === 'text').map(s => s.text);
  expect(texts(1e15, [0, 5e14, 1e15])).toEqual(['0', '5E14', '1E15']);
  expect(texts(1e12, [0, 5e11, 1e12])).toEqual(['0', '500B', '1T']);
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
  const far = numberLine(0, 10, [0, 10], [{ kind: 'range', from: 20, to: 30, color: 8 }, { kind: 'range', from: 2, to: 3, color: 8 }], { kind: 'auto' });
  expect(far.shapes.filter(s => s.tag === 'rect').map(s => s.cls.includes('active-numberline-outside'))).toEqual([true, false]);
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

it('draws the same shape at any scale', () => {
  const at = (r: number) => shapeDrawing('circle', [r], ['r']).shapes[0]!.a.r;
  expect(at(1e-13)).toBe(at(1));
  expect(at(1e300)).toBe(at(1));
  const tri = shapeDrawing('triangle', [1e308, 1e308, 150], ['a', 'b', 'c']);
  expect(isDrawing(tri)).toBe(true);
  expect(tri.shapes[0]!.points).toEqual(shapeDrawing('triangle', [1, 1, 150], ['a', 'b', 'c']).shapes[0]!.points);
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
  expect(isDrawing({ ...ok, shapes: [{ tag: 'rect', cls: 'active-x', a: { x: Infinity } }] })).toBe(false);
  expect(isDrawing({ box: [10, 10], shapes: Array.from({ length: 601 }, () => ({ tag: 'rect', cls: 'active-x', a: {} })) })).toBe(false);
  expect(drawingSvg(ok as never, 'active-svg')).toBe('<svg class="active-svg" viewBox="0 0 10 10" aria-hidden="true" focusable="false"><text class="active-x" x="1" y="1" text-anchor="middle">0.5</text></svg>');
});

it('keeps number lines with locale separators', () => {
  for (const locale of ['ar-EG', 'fa-IR', 'de-DE', 'en-IN']) {
    const d = numberLine(0, 1, [0, 0.5, 1], [{ kind: 'point', value: 0.5, color: 1 }], { kind: 'fixed', digits: 1 }, locale);
    expect(isDrawing(d), locale).toBe(true);
  }
  expect(doc(renderActive(calc + ':::numberline[N]{min=0 max=1 ticks=0.5}\n::point[x]{value=guess}\n:::\n', { locale: 'ar-EG' }).html).querySelector('svg')).not.toBeNull();
  // Text is still escaped and bounded.
  expect(isDrawing({ box: [1, 1], shapes: [{ tag: 'text', cls: 'active-x', a: {}, text: 'a\u0000' }] })).toBe(false);
  expect(isDrawing({ box: [1, 1], shapes: [{ tag: 'text', cls: 'active-x', a: {}, text: 'x'.repeat(401) }] })).toBe(false);
  expect(drawingSvg({ box: [1, 1], shapes: [{ tag: 'text', cls: 'active-x', a: {}, text: '<b>&"' }] }, 'active-svg')).toContain('&lt;b&gt;&amp;&quot;');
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
  const eight = Array.from({ length: 8 }, (_, i) => `::point[P${i}]{value=${i / 10}}`).join('\n');
  expect([...doc(render(`:::numberline[N]{min=0 max=1}\n${eight}\n:::\n`).html).querySelectorAll('li')].map(li => li.getAttribute('data-active-color'))).toEqual(['1', '2', '3', '4', '5', '6', '7', '1']);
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

it('limits number-line ticks and marks per document, in source order (#355)', () => {
  // 50 ticks and 1 point: 51 each, 39 of them use 1989 of the 2000.
  const big = (i: number) => `:::numberline[L${i}]{min=0 max=49 ticks=1}\n::point[p]{value=guess}\n:::`;
  const lines = Array.from({ length: 39 }, (_, i) => big(i)).join('\n\n');
  const points = (n: number) => Array.from({ length: n }, (_, i) => `::point[p${i}]{value=guess}`).join('\n');
  // 2 end ticks and 9 points: exactly the remaining 11.
  const full = `${lines}\n\n:::numberline[Last]{min=0 max=1}\n${points(9)}\n:::`;
  expect(errors(full)).toEqual([]);
  expect(doc(render(full).html).querySelectorAll('figure.active-numberline svg')).toHaveLength(40);
  const r = render(`${full}\n\n:::numberline[Over]{min=0 max=1}\n::point[p]{value=guess}\n:::\n`);
  const msgs = r.messages.filter(m => m.severity === 'error');
  expect(msgs.map(m => m.message)).toEqual(['document exceeds 2000 number-line ticks and marks in total']);
  // The document starts at line 9; 39 lines of 4, then Last (12 lines with its blank) and Over.
  expect(msgs[0]!.line).toBe(9 + 39 * 4 + 12);
  const d = doc(r.html);
  expect(d.querySelectorAll('figure.active-numberline')).toHaveLength(40);
  expect(d.querySelector('.active-error')!.textContent).toBe('⚠ document exceeds 2000 number-line ticks and marks in total');
  // A number line refused for another reason uses none of the budget.
  const refused = Array.from({ length: 40 }, (_, i) => `:::numberline[R${i}]{min=0 max=49 ticks=1 step=1}\n::point[p]{value=guess}\n:::`).join('\n\n');
  expect(errors(`${refused}\n\n${full}`)).toEqual(Array(40).fill('numberline accepts only min, max, ticks and format'));
});

it('reports the number-line budget even in a hidden branch, at the number line', () => {
  const lines = Array.from({ length: 40 }, (_, i) => `:::numberline[L${i}]{min=0 max=49 ticks=1}\n::point[p]{value=guess}\n:::`).join('\n\n');
  const r = render(`::::when[a > 5]\n${lines}\n::::\n`);
  const msgs = r.messages.filter(m => m.severity === 'error');
  expect(msgs.map(m => m.message)).toEqual(['document exceeds 2000 number-line ticks and marks in total']);
  // The when is at line 9, so the 40th number line starts at 10 + 39 * 4.
  expect(msgs[0]!.line).toBe(10 + 39 * 4);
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

it('limits grid cells per document, all grids together', () => {
  const five = Array.from({ length: 5 }, (_, i) => `::grid[G${i}]{total=400 filled=1}`).join('\n\n');
  expect(errors(five)).toEqual([]);
  expect(doc(render(five).html).querySelectorAll('.active-grid-cell')).toHaveLength(2000);
  const r = render(`${five}\n\n::grid[One more]{total=1 filled=1}\n\n::grid[Many]{total=400 filled=1}`);
  expect(r.messages.filter(m => m.severity === 'error').map(m => m.message)).toEqual(['document exceeds 2000 grid cells in total', 'document exceeds 2000 grid cells in total']);
  expect(doc(r.html).querySelectorAll('.active-grid-cell')).toHaveLength(2000);
  // A grid refused for its own size doesn't use the budget.
  expect(errors(`::grid[Big]{total=401 filled=1}\n\n${five}`)).toEqual(['total must be a whole number from 1 to 400']);
  // Nor does one refused for another attribute: it renders no cells.
  const badColumns = Array.from({ length: 5 }, (_, i) => `::grid[B${i}]{total=400 filled=1 columns=30}`).join('\n\n');
  expect(errors(`${badColumns}\n\n::grid[Ok]{total=10 filled=1}`)).toEqual(Array(5).fill('columns must be a whole number from 1 to 20'));
});

it('reports the grid budget even in a hidden branch, at the grid', () => {
  const five = Array.from({ length: 5 }, (_, i) => `::grid[G${i}]{total=400 filled=1}`).join('\n\n');
  const r = render(`:::when[a > 5]\n${five}\n\n::grid[Extra]{total=1 filled=1}\n:::`);
  const msgs = r.messages.filter(m => m.severity === 'error');
  expect(msgs.map(m => m.message)).toEqual(['document exceeds 2000 grid cells in total']);
  expect(msgs[0]!.line).toBe(20);
});

/* Tone (#170) */

it('adds a tone class from good and bad conditions; bad wins', () => {
  const tone = (attrs: string) => doc(render(`:value[guess]{${attrs}}`).html).querySelector('output')!.className;
  expect(tone('good="guess < 0.5"')).toBe('active-value active-tone-good');
  expect(tone('bad="guess < 0.5"')).toBe('active-value active-tone-bad');
  expect(tone('good="guess < 0.5" bad="guess > 0.3"')).toBe('active-value active-tone-bad');
  expect(tone('good="guess > 0.5" bad="guess > 0.9"')).toBe('active-value');
  // An error in either condition gives no tone, even when the other holds.
  expect(tone('good="1/(a-a) > 0" bad="guess < 0.5"')).toBe('active-value');
  expect(tone('good="guess < 0.5" bad="nope"')).toBe('active-value');
  const out = doc(render(':value[guess]{good="guess < 0.5"}', true).html).querySelector('output')!;
  expect([out.className, out.getAttribute('data-active-good')]).toEqual(['active-value active-tone-good', 'guess < 0.5']);
});

it('reports tone condition errors without a tone', () => {
  expect(errors(':value[guess]{good="nope > 1"}')).toEqual(['value good: unknown name "nope"']);
  expect(errors(':value[guess]{good="1/(a-a) > 0" bad="guess < 0.5"}')).toEqual(['value good: division by zero']);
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
