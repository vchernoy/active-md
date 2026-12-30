import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { renderActive } from '../packages/remark/src/index';

const css = readFileSync(new URL('../packages/runtime/style.css', import.meta.url), 'utf8');
/** What math looked like before it was kept inside its own box. */
const loose = '.active-doc .katex { display: inline !important; padding: 0 !important; clip-path: none !important; }';
const show = (page: Page, markdown: string, extra = '') => page.setContent(
  `<!doctype html><style>body { margin: 0; font: 16px/1.5 serif; background: #fff; } ${css} ${extra}</style>
  <header style="height: 300px">Host</header><main>${renderActive(markdown).html}</main><footer style="height: 300px">Host</footer>`);

/** Pixels that differ clearly between two screenshots. */
const changed = async (page: Page, before: Buffer, after: Buffer) => page.evaluate(async shots => {
  const [a, b] = await Promise.all(shots.map(async shot => {
    const image = new Image();
    image.src = `data:image/png;base64,${shot}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height);
  }));
  if (a!.width !== b!.width || a!.height !== b!.height) return Infinity;
  let count = 0;
  for (let i = 0; i < a!.data.length; i += 4)
    if ([0, 1, 2].reduce((sum, c) => sum + Math.abs(a!.data[i + c]! - b!.data[i + c]!), 0) > 30) count++;
  return count;
}, [before, after].map(shot => shot.toString('base64')));

const ordinary = [
  'x^2', 'gjpqy', 'f^{f^f}', 'Q_{Q_Q}', String.raw`\dfrac{\dfrac{a}{b}}{\dfrac{c}{d}}`, String.raw`\left(\frac{\frac{a}{b}}{c}\right)`,
  String.raw`\int_0^\infty e^{-x^2}\,dx`, String.raw`\oint_{\partial D} \vec F \cdot d\vec s`, String.raw`\sum_{\mathclap{1\le i\le n}} x_i`, String.raw`\prod_{k=1}^{K} k`,
  String.raw`\begin{pmatrix}1&2\\3&4\\5&6\end{pmatrix}`, String.raw`\begin{cases}x & x\ge 0\\-x & x<0\end{cases}`,
  String.raw`\hat{A}\tilde{\tilde{A}}\vec{v}\acute{\hat{E}}`, String.raw`\widehat{ABC}+\overline{AB}+\underline{gjy}`, String.raw`\overbrace{a+b}^{n}+\underbrace{a+b}_{n}`,
  String.raw`\sqrt[3]{\sqrt{\sqrt{x}}}`, String.raw`\mathbb{R}\mathcal{L}\mathscr{F}\mathfrak{g}`, String.raw`\Huge gjf`, String.raw`A\xrightarrow[below]{above}B`, String.raw`\boxed{E=mc^2}`,
];
/** Formulas that paint outside the box KaTeX gives them, by no more than a line. */
const raised = [
  String.raw`\rule{2cm}{0.4pt}`, String.raw`\rule{1em}{1em}`, String.raw`\raisebox{0.5em}{x}`, String.raw`\raisebox{-0.5em}{y}`,
  String.raw`\colorbox{yellow}{Aj}`, String.raw`\smash{\frac{1}{2}}`, String.raw`\smash[b]{y}`, String.raw`\dddot{x}`,
];
const everywhere = (formulas: readonly string[]) => formulas.map(tex =>
  `Text $${tex}$, and gjA.\n\n| a | b |\n|---|---|\n| $${tex}$ | b |\n\n$$\n${tex}\n$$`).join('\n\n');

test('math paints inside the document, not over the host page above and below it', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 1500 });
  const tall = String.raw`\begin{matrix}${Array.from({ length: 20 }, () => 'a').join('\\\\')}\end{matrix}`;
  for (const tex of [
    String.raw`\rule{50em}{50em}`, String.raw`\raisebox{12em}{\text{raised}}`, String.raw`\raisebox{-12em}{\text{lowered}}`,
    String.raw`\smash{\rule{5em}{30em}}`, `\\smash[t]{${tall}}`, `\\smash[b]{${tall}}`, `\\colorbox{yellow}{\\(${tall}\\)}`,
  ])
    for (const markdown of [`$${tex}$`, `Text $${tex}$`, `$$\n${tex}\n$$`, `> - $${tex}$`]) {
      await show(page, markdown);
      expect(await page.locator('.active-math math mpadded').count(), markdown).toBeGreaterThan(0);
      const outside = await page.evaluate(() => {
        const { top, bottom } = document.querySelector('.active-doc')!.getBoundingClientRect();
        const hits: string[] = [];
        // Half an em (8px) is the room for a slightly raised or lowered part.
        for (let y = 2; y < innerHeight; y += 4) if (y < top - 8 || y > bottom + 8)
          for (let x = 2; x < innerWidth; x += 8) if (document.elementFromPoint(x, y)?.closest('.active-doc')) hits.push(`${x},${y}`);
        return hits;
      });
      expect(outside, markdown).toEqual([]);
    }
});

test('ordinary formulas are not cut or moved', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  const boxes = () => page.locator('.active-doc :is(p, td, math)').evaluateAll(all => all.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }));
  await show(page, everywhere(ordinary), loose);
  const [before, looseBoxes] = [await page.screenshot({ fullPage: true }), await boxes()];
  await show(page, everywhere(ordinary));
  const [after, ownBoxes] = [await page.screenshot({ fullPage: true }), await boxes()];
  expect(ownBoxes).toHaveLength(looseBoxes.length);
  ownBoxes.forEach((box, i) => box.forEach((n, k) => expect(Math.abs(n - looseBoxes[i]![k]!)).toBeLessThan(1)));
  expect(await changed(page, before, after)).toBe(0);
});

test('a small rule and a slightly raised, lowered, boxed or smashed part stay whole', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await show(page, everywhere(raised), '.active-doc .katex { clip-path: none !important; }');
  const before = await page.screenshot({ fullPage: true });
  await show(page, everywhere(raised));
  expect(await changed(page, before, await page.screenshot({ fullPage: true }))).toBe(0);
});

test('a wide display formula still scrolls to its end where the host scrolls it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await show(page, `$$\n${Array.from({ length: 300 }, (_, i) => `x_{${i}}`).join('+')}\n$$`, '.active-math-display { overflow-x: auto; }');
  expect(await page.locator('.active-math-display').evaluate(formula => {
    formula.scrollLeft = formula.scrollWidth;
    const { right, top, height } = formula.getBoundingClientRect();
    return { scrolled: formula.scrollLeft > 5000, end: !!document.elementFromPoint(right - 8, top + height / 2)?.closest('math') };
  })).toEqual({ scrolled: true, end: true });
});

test('only math is clipped: the popup of a control can leave the document', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await show(page, '```calc\ninput n = 2\n```\n\n:input[n] and $x^2$');
  const popup = await page.locator('.active-input').first().evaluate((control: HTMLElement) => {
    control.style.position = 'relative';
    control.insertAdjacentHTML('beforeend', '<span id="popup" style="position: absolute; left: 0; bottom: 100%; width: 80px; height: 80px"></span>');
    const { left, top } = document.querySelector('#popup')!.getBoundingClientRect();
    return { above: top < document.querySelector('.active-doc')!.getBoundingClientRect().top - 40, hit: document.elementFromPoint(left + 5, top + 5)?.id };
  });
  expect(popup).toEqual({ above: true, hit: 'popup' });
});
