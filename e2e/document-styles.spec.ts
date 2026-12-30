import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ViteDevServer } from 'vite';
import { renderActive } from '../packages/remark/src/index';
import { createPlaygroundServer } from './playground-server';

// Optional document styles (styles.css): data-active-style on an ancestor, CSS only, native controls.
const base = readFileSync(new URL('../packages/runtime/style.css', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../packages/runtime/styles.css', import.meta.url), 'utf8');
const markdown = [
  '```calc', 'input n = 2 in 0..9', '```', '', '::slider[Amount]{input=n step=1}', '',
  ':::radio[Size]{input=n}', '::option[Small]{value=1}', '::option[Large]{value=2}', ':::', '',
  ':::question{type=single}', 'Pick', '', '::choice[A]{correct}', '::choice[B]', ':::', '',
  ':::question{type=multiple}', 'Pick', '', '::choice[C]{correct}', '::choice[D]', ':::', '',
  '::quiz-submit[Check]',
].join('\n');
const STYLES = ['sketch', 'brutal', 'notebook', 'chalkboard', 'paper', 'technical', 'contrast'];

async function load(page: Page, wrapper: string): Promise<void> {
  await page.setContent(`${wrapper.replace('%', renderActive(markdown, { quizManifest: true }).html)}`);
  await page.addStyleTag({ content: base });
  await page.addStyleTag({ content: styles });
}
const setStyle = (page: Page, value: string | null) => page.locator('#wrap').evaluate((el, v) => {
  if (v === null) el.removeAttribute('data-active-style'); else el.setAttribute('data-active-style', v);
}, value);

test('each style applies only under data-active-style and keeps controls native', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => requests.push(request.url()));
  await load(page, '<div id="wrap">%</div>');
  const radio = page.locator('input[type="radio"][data-active-choice]').first();
  const checkbox = page.locator('input[type="checkbox"]').first();
  await expect(radio).not.toHaveCSS('appearance', 'none');
  for (const style of STYLES) {
    await setStyle(page, style);
    await expect(radio).toHaveCSS('appearance', 'none');
    await expect(checkbox).toHaveCSS('appearance', 'none');
    await expect(page.locator('.active-question').first()).not.toHaveCSS('border-top-width', '1px');
  }
  // Still real form controls: clicking and the keyboard toggle them.
  await radio.click();
  await expect(radio).toBeChecked();
  // Tab from the last radio to the checkbox: keyboard focus shows the drawn :focus-visible ring.
  await page.locator('input[type="radio"]').last().focus();
  await page.keyboard.press('Tab');
  await expect(checkbox).toBeFocused();
  await page.keyboard.press('Space');
  await expect(checkbox).toBeChecked();
  await expect(checkbox).toHaveCSS('outline-style', 'dashed');
  for (const value of ['plain', 'unknown-style', null]) {
    await setStyle(page, value);
    await expect(radio).not.toHaveCSS('appearance', 'none');
  }
  expect(requests).toEqual([]);
});

test('the 0.12 class active-sketch still selects the hand-drawn style', async ({ page }) => {
  await load(page, '<div class="active-sketch">%</div>');
  await expect(page.locator('input[type="radio"]').first()).toHaveCSS('appearance', 'none');
  await expect(page.locator('.active-quiz-check')).toHaveCSS('transform', /matrix/);
});

test('forced colors fall back to native radios and checkboxes so checked states stay visible', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await load(page, '<div id="wrap">%</div>');
  for (const style of STYLES) {
    await setStyle(page, style);
    for (const kind of ['radio', 'checkbox']) {
      const input = page.locator(`input[type="${kind}"]`).first();
      await expect(input).not.toHaveCSS('appearance', 'none');
      expect(await input.evaluate(el => getComputedStyle(el, '::before').content)).toBe('none');
    }
  }
});

test('drawn lines follow the document text color, also on a button with its own text color', async ({ page }) => {
  // A light-on-dark host that sets no color-scheme.
  await load(page, '<div id="wrap" style="color: rgb(240, 240, 240); background: rgb(20, 20, 20)">%</div>');
  for (const style of ['sketch', 'brutal']) {
    await setStyle(page, style);
    for (const kind of ['radio', 'checkbox']) {
      await expect(page.locator(`input[type="${kind}"]`).first()).toHaveCSS('border-top-color', 'rgb(240, 240, 240)');
    }
    // Brutal paints dark text on its yellow button; the outline must still be the document ink.
    await expect(page.locator('.active-quiz-check')).toHaveCSS('border-top-color', 'rgb(240, 240, 240)');
  }
  await expect(page.locator('.active-quiz-check')).toHaveCSS('-webkit-text-fill-color', 'rgb(17, 17, 17)');
});

test('notebook paper and the chalkboard keep host-coloured labels readable', async ({ page }) => {
  // The host colours labels grey for its own background, which the paper and the board replace.
  await load(page, '<style>.active-input-label { color: rgb(150, 150, 150); }</style><div id="wrap">%</div>');
  for (const [style, text] of [['notebook', 'rgb(34, 48, 77)'], ['chalkboard', 'rgb(238, 242, 234)']] as const) {
    await setStyle(page, style);
    await expect(page.locator('.active-doc')).toHaveCSS('color', text);
    await expect(page.locator('.active-input-label').first()).toHaveCSS('color', text);
  }
});

test('notebook and chalkboard keep inline code and code blocks readable over host code colours', async ({ page }) => {
  // The host gives code a near-white panel (light theme) or a dark panel (dark theme).
  for (const panel of ['rgb(246, 248, 250)', 'rgb(21, 27, 35)']) {
    await page.setContent(`<style>.active-doc code, .active-doc pre { background: ${panel}; color: inherit; }</style><div id="wrap">${renderActive('Use `x` here.\n\n```\nblock\n```').html}</div>`);
    await page.addStyleTag({ content: base });
    await page.addStyleTag({ content: styles });
    for (const [style, bg, fg] of [['notebook', 'rgb(239, 233, 214)', 'rgb(34, 48, 77)'], ['chalkboard', 'rgba(255, 255, 255, 0.1)', 'rgb(246, 248, 242)']] as const) {
      await setStyle(page, style);
      await expect(page.locator('p code')).toHaveCSS('background-color', bg);
      await expect(page.locator('p code')).toHaveCSS('color', fg);
      await expect(page.locator('pre')).toHaveCSS('background-color', bg);
      await expect(page.locator('pre code')).toHaveCSS('color', fg);
    }
  }
});

test.describe('playground', () => {
  let server: ViteDevServer;
  let url: string;
  test.beforeAll(async () => {
    server = await createPlaygroundServer();
    await server.listen();
    url = server.resolvedUrls!.local[0]!;
  });
  test.afterAll(async () => { await server?.close(); });

  test('a formatted box looks like a plain number box in every style', async ({ page }) => {
    await page.goto(url + '?example=readable-controls');
    const plain = page.locator('#doc input[type="number"][data-active-input="principal"]').first();
    const formatted = page.locator('#doc input[data-active-format][data-active-input="rate"]');
    const look = (box: typeof plain) => box.evaluate(el => {
      const s = getComputedStyle(el);
      return [s.borderTopWidth, s.borderTopStyle, s.borderTopColor, s.borderBottomWidth, s.borderTopLeftRadius, s.backgroundColor, s.color, s.paddingTop, s.paddingInlineStart, s.fontFamily, Math.round(el.getBoundingClientRect().height * 10) / 10].join(' | ');
    });
    for (const style of ['plain', 'sketch', 'brutal', 'notebook', 'chalkboard', 'paper', 'technical', 'contrast']) {
      await page.getByRole('combobox', { name: 'Style' }).selectOption(style);
      expect(await look(formatted), style).toBe(await look(plain));
      // The text stops before the arrows: the end padding is at least as wide as the stepper.
      const clear = await formatted.evaluate(el => parseFloat(getComputedStyle(el).paddingInlineEnd) >= el.parentElement!.querySelector<HTMLElement>('.active-stepper')!.getBoundingClientRect().width);
      expect(clear, style).toBe(true);
    }
  });

  test('without a range, a formatted box and a plain box of the same value are equally wide', async ({ page }) => {
    await page.goto(url + '?playground');
    await page.locator('#mode-edit').click();
    await page.locator('#source').fill('```calc\ninput a = 1000\ninput b = 1000\ninput c = 1000 in 0..10000\ninput d = 1000 in 0..10000\n```\n\n'
      + ':edit{input=a}\n:edit{input=b format=int}\n\n:edit{input=c}\n:edit{input=d format=int}');
    await page.locator('#mode-view').click();
    await expect(page.locator('#share-ai')).toBeEnabled();
    const width = (name: string) => page.locator(`#doc input[data-active-input="${name}"]`).evaluate(el => Math.round(el.getBoundingClientRect().width * 10) / 10);
    expect(await width('b')).toBe(await width('a'));
    // With a range both fit the widest bound; the formatted one also counts its separators ("10,000").
    expect(await width('d')).toBeGreaterThan(await width('c'));
  });

  test("an inline slider's readout sits on the text line, like a :value next to it", async ({ page }) => {
    await page.goto(url + '?playground');
    await page.locator('#mode-edit').click();
    await page.locator('#source').fill('```calc\ninput x = 10000 in 0..10000\n```\n\n'
      + '- :slider{input=x}% printed by the slider\n- :slider{input=x output=none} :value[x]% printed by value\n');
    await page.locator('#mode-view').click();
    await expect(page.locator('#share-ai')).toBeEnabled();
    // Top of the readout's text against the top of the words after it, and the slider's middle against theirs.
    const offsets = (item: number) => page.locator('#doc li').nth(item).evaluate(li => {
      const box = (node: Node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects()[0]!;
      };
      const out = box(li.querySelector('output')!);
      const text = box([...li.childNodes].find(n => n.nodeType === 3 && n.textContent!.includes('printed'))!);
      const slider = li.querySelector('input')!.getBoundingClientRect();
      const r = (n: number) => Math.round(n * 10) / 10;
      return [r(out.top - text.top), r((slider.top + slider.bottom - text.top - text.bottom) / 2)];
    });
    for (const style of ['plain', 'sketch', 'brutal', 'notebook', 'chalkboard', 'paper', 'technical', 'contrast']) {
      await page.getByRole('combobox', { name: 'Style' }).selectOption(style);
      const [own, value] = [await offsets(0), await offsets(1)];
      expect(Math.abs(own[0]!), style).toBeLessThanOrEqual(0.5);
      expect(Math.abs(value[0]!), style).toBeLessThanOrEqual(0.5);
      // The slider itself stays centred on the line.
      expect(Math.abs(own[1]!), style).toBeLessThanOrEqual(1.5);
    }
  });

  test('Style lists every document style, applies the choice and remembers it after reload', async ({ page }) => {
    await page.goto(url + '?playground');
    const select = page.getByRole('combobox', { name: 'Style' });
    const doc = page.locator('#doc');
    await expect(select.locator('option')).toHaveText(['Plain', 'Hand-drawn', 'Bold (neo-brutalism)', 'Notebook', 'Chalkboard', 'Paper', 'Technical', 'High Contrast']);
    await expect(select).toHaveValue('plain');
    await expect(doc).not.toHaveAttribute('data-active-style');
    await select.selectOption('brutal');
    await expect(doc).toHaveAttribute('data-active-style', 'brutal');
    await expect(select).toHaveCSS("border-top-width", "3px");
    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Style' })).toHaveValue('brutal');
    await expect(doc).toHaveAttribute('data-active-style', 'brutal');
    await expect(select).toHaveCSS("border-top-width", "3px");
    await page.getByRole('combobox', { name: 'Style' }).selectOption('plain');
    await expect(doc).not.toHaveAttribute('data-active-style');
  });

  test('a trip calculator keeps its drawing after switching styles', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'Compare raster output within a single engine.');
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 900, height: 1100 });
    await page.goto(url + '?playground');
    await page.locator('#mode-edit').click();
    await page.locator('#source').fill([
      '## Trip time comparison', '',
      '```calc', 'input a = 100 in 1..200', 'input b = 120 in 1..200', 'input show = 0',
      'first = 6000 / a', 'second = 6000 / b', '```', '',
      '::button[City 50 vs 60]{apply="{a: 50, b: 60}"}',
      '::button[Highway 100 vs 120]{apply="{a: 100, b: 120}"}',
      '::button[Swap cars]{apply="{a: b, b: a}"}', '',
      '| Car 1 | Car 2 |', '| --- | --- |',
      '| :edit{input=a} km/h | :edit{input=b} km/h |', '',
      ':::bars[Trip time in minutes]{format=fixed:1}', '::bar[Car 1]{value=first}',
      '::bar[Car 2]{value=second}', ':::', '',
      ':checkbox[Show detailed results]{input=show}', '',
      ':::details[Model assumptions]', 'Each car travels 100 km at constant speed.', ':::',
    ].join('\n'));
    await page.locator('#mode-view').click();
    const fixture = page.locator('#doc .active-doc').first();
    await expect(fixture.locator('table input')).toHaveCount(2);
    await expect(fixture.locator('.active-apply')).toHaveCount(3);
    await expect(fixture.getByRole('checkbox', { name: 'Show detailed results' })).toBeVisible();
    await fixture.locator('summary').click();
    await page.mouse.move(0, 0);
    const style = page.locator('#doc-style');
    const frames = new Map<string, Buffer>();
    for (const id of ['plain', ...STYLES, 'sketch']) {
      await style.selectOption(id);
      await fixture.evaluate(async el => { el.getBoundingClientRect(); await document.fonts.ready; });
      const frame = await fixture.screenshot({ animations: 'disabled' });
      if (frames.has(id)) {
        expect(frame.equals(frames.get(id)!)).toBe(true);
      } else {
        expect([...frames.values()].some(previous => previous.equals(frame)), id).toBe(false);
        frames.set(id, frame);
        await info.attach(id, { body: frame, contentType: 'image/png' });
      }
    }
  });

  test('appearance, density and style are restored independently', async ({ page }) => {
    await page.goto(url + '?playground');
    await page.locator('#doc-style').selectOption('technical');
    await page.locator('#density').selectOption('compact');
    await page.locator('#appearance').selectOption('dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
    await expect(page.locator('#doc')).toHaveAttribute('data-active-style', 'technical');
    await page.locator('#appearance').selectOption('system');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  });

  test('a 0.12 Hand-drawn choice becomes the sketch style', async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('active-md.playground.sketch.v1', 'on');
        sessionStorage.setItem('seeded', '1');
      }
    });
    await page.goto(url + '?playground');
    await expect(page.getByRole('combobox', { name: 'Style' })).toHaveValue('sketch');
    await expect(page.locator('#doc')).toHaveAttribute('data-active-style', 'sketch');
  });
});

test('rendered blockquotes have a visible rule in plain and chalkboard styles', async ({ page }) => {
  const html = renderActive('Normal paragraph.\n\n> It is my quote.').html;
  await page.setContent(`<div id="wrap">${html}</div>`);
  await page.addStyleTag({ content: base });
  await page.addStyleTag({ content: styles });

  const quote = page.locator('blockquote');
  await expect(quote).toBeVisible();
  await expect(quote).toHaveText('It is my quote.');
  for (const style of ['plain', 'chalkboard']) {
    await setStyle(page, style);
    await expect(quote).toHaveCSS('border-inline-start-style', 'solid');
    await expect(quote).toHaveCSS('border-inline-start-width', '3px');
    await expect(quote).toHaveCSS('border-inline-start-color', await quote.evaluate(el => getComputedStyle(el).color));
  }
  await expect(page.getByText('Normal paragraph.')).toHaveCSS('border-inline-start-width', '0px');
});

test('plain group corners yield to ancestor styles and legacy sketch', async ({ page }) => {
  await load(page, '<div id="wrap"><div>%</div></div>');
  const question = page.locator('.active-question').first();
  await page.locator(".active-doc").first().evaluate(el => el.insertAdjacentHTML("beforeend", '<fieldset class="active-controls" style="font-size:20px"></fieldset>'));
  const smooth = await page.evaluate(() => CSS.supports('corner-shape', 'superellipse(1.5)'));
  await expect(page.locator(".active-controls")).toHaveCSS("border-top-left-radius", smooth ? "13.5px" : "10px");
  await expect(question).toHaveCSS('border-top-left-radius', smooth ? '11px' : '8px');
  if (smooth) await expect(question).toHaveCSS('corner-top-left-shape', 'superellipse(1.5)');
  for (const style of STYLES) {
    await setStyle(page, style);
    if (smooth) await expect(question).not.toHaveCSS('corner-top-left-shape', 'superellipse(1.5)');
  }
  for (const value of ['plain', 'unknown-style', null]) {
    await setStyle(page, value);
    await expect(question).toHaveCSS('border-top-left-radius', smooth ? '11px' : '8px');
    await expect(page.locator('.active-controls')).toHaveCSS('border-top-left-radius', smooth ? '13.5px' : '10px');
    if (smooth) await expect(question).toHaveCSS('corner-top-left-shape', 'superellipse(1.5)');
  }
  await page.locator('#wrap').evaluate(el => el.classList.add('active-sketch'));
  if (smooth) await expect(question).not.toHaveCSS('corner-top-left-shape', 'superellipse(1.5)');
});

test('actions and groups follow the same eight profiles as quiz controls', async ({ page }) => {
  await load(page, '<div id="wrap">%</div>');
  await page.locator('.active-doc').first().evaluate(el => {
    el.insertAdjacentHTML('beforeend', '<fieldset class="active-controls"><button disabled class="active-apply">Apply</button></fieldset>');
  });
  const profile = (selector: string) => page.locator(selector).first().evaluate(el => {
    const s = getComputedStyle(el);
    return [s.borderTopWidth, s.borderRadius, s.getPropertyValue('corner-shape'), s.fontFamily, s.boxShadow];
  });
  for (const style of [null, ...STYLES, null]) {
    await setStyle(page, style);
    expect(await profile('.active-apply')).toEqual(await profile('.active-quiz-check'));
    if (style) expect(await profile('.active-controls')).toEqual(await profile('.active-question'));
  }
});

test('standalone labels, tables and disclosures retain their roles in every style', async ({ page }) => {
  await load(page, '<div id="wrap">%</div>');
  await page.locator('.active-doc').first().evaluate(el => {
    el.insertAdjacentHTML('beforeend', `<label class="active-toggle"><input type="checkbox">Show details</label>
      <details><summary>Notes</summary>Assumptions</details>
      <table><thead><tr><th>Car</th></tr></thead><tbody><tr><td>100</td></tr></tbody></table>`);
  });
  for (const style of ['plain', ...STYLES]) {
    await setStyle(page, style);
    await expect(page.locator('.active-toggle')).toHaveCSS('column-gap', '8px');
    await page.locator('.active-toggle').click();
    await page.locator('summary').click();
    await expect(page.locator('details')).toHaveJSProperty('open', true);
    if (style !== 'plain') {
      await expect(page.locator('th')).toHaveCSS('border-bottom-style', 'solid');
      await expect(page.locator('details')).toHaveCSS('border-top-style', 'solid');
      const font = await page.locator('summary').evaluate(el => getComputedStyle(el).fontFamily);
      await expect(page.locator('th')).toHaveCSS('font-family', font);
    }
    await page.locator('summary').click();
  }
});
