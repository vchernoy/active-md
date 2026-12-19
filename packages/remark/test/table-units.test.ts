// @vitest-environment jsdom
import { formatNumber, parseFormat, type Format } from '@vchernoy/calc';
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';
import { MAX_UNIT_LENGTH, StringOutput, cellText, cellUnits, generatedTable, unitFits, unitText } from '../src/generator.js';

/** Units on the columns of a generated table (prefix, suffix) and caption=hidden (#607). */

const CALC = `\`\`\`calc
input years = 3 in 0..40
fn step(r) r with { year: r.year + 1, net: r.net - 1500.5, share: r.share - 40 }
y0 = { year: 0, net: 1234.5, share: 55.5 }
items = [{ name: "Pay", amount: 3000 }, { name: "Rent", amount: -1234.5 }, { name: "Rounding", amount: -0.004 }]
\`\`\`
`;
// The calc block is lines 1–6; a document's first directive is on line 8.
const render = (body: string, locale = 'en-US') => renderActive(`${CALC}\n${body}`, { locale });
const messages = (body: string) => render(body).messages.map(m => [m.line, m.severity, m.message]);
const dom = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d; };
const table = (cols: string, attrs = 'from=y0 next="step(row)" limit=3') => `:::table[Net by year]{${attrs}}\n${cols}\n:::\n`;
const cells = (html: string) => [...dom(html).querySelectorAll('tbody tr')].map(tr => [...tr.children].map(c => c.textContent));
const fmt = (spec: string) => parseFormat(spec) as Format;

const FORMATS = ['auto', 'int', 'fixed', 'fixed:2', 'percent', 'percent:1', 'pct', 'pct:2', 'plain', 'plain:3', 'compact', 'compact:3'];
// LTR and RTL, ASCII and U+2212 minus, signs with direction marks, a leading percent sign (tr-TR, eu), and two
// locales that write the sign inside the text (sw compact "elfu -1.2", blo percent "% -12") where ICU has them.
const LOCALES = ['en-US', 'de-DE', 'fr-FR', 'fi-FI', 'sv-SE', 'tr-TR', 'eu', 'hi-IN', 'ja-JP', 'ar-EG', 'ar', 'fa-IR', 'he-IL', 'ps', 'ur', 'ckb', 'sw', 'blo'];
const VALUES = [-1234.5678, -1, -0.5, -0.004, -0, 0, 0.004, 1234.5678, -999999, -2.5e17, -1e-9, -1e21, 1e21];

describe('cellText: the one text of a numeric cell', () => {
  it('writes prefix, number and suffix, with a negative sign in front of the prefix', () => {
    const usd = { prefix: '$' }, percent = { suffix: ' %' }, both = { prefix: '$', suffix: ' per year' };
    expect(cellText(1234.5, fmt('int'), 'en-US', usd)).toBe('$1,235');
    expect(cellText(-1234.5, fmt('int'), 'en-US', usd)).toBe('-$1,235');
    expect(cellText(-1234.5, fmt('fixed:2'), 'en-US', both)).toBe('-$1,234.50 per year');
    expect(cellText(-12.5, fmt('fixed:1'), 'en-US', percent)).toBe('-12.5 %');
    expect(cellText(0, fmt('int'), 'en-US', both)).toBe('$0 per year');
    expect(cellText(-1234.5, fmt('int'), 'en-US')).toBe('-1,235');
    expect(cellText(-1234.5, fmt('int'), 'en-US', {})).toBe('-1,235');
  });

  it.each([
    ['auto', '-$1,234.5678', '$0', '-$2,500,000,000,000,000'],
    ['int', '-$1,235', '$0', '-$2,500,000,000,000,000'],
    ['fixed', '-$1,235', '$0', '-$2,500,000,000,000,000'],
    ['fixed:2', '-$1,234.57', '$0.00', '-$2,500,000,000,000,000.00'],
    ['percent', '-$123,457%', '$0%', '-$250,000,000,000,000,000%'],
    ['percent:1', '-$123,456.8%', '$0.0%', '-$250,000,000,000,000,000.0%'],
    ['pct', '-$1,235%', '$0%', '-$2,500,000,000,000,000%'],
    ['pct:2', '-$1,234.57%', '$0.00%', '-$2,500,000,000,000,000.00%'],
    ['plain', '-$1234.5678', '$0', '-$2500000000000000'],
    ['plain:3', '-$1234.568', '$0.000', '-$2500000000000000.000'],
    ['compact', '-$1.2K', '$0', '-$2.5E15'],
    ['compact:3', '-$1.23K', '$0', '-$2.5E15'],
  ])('format=%s: negative, zero, negative zero and a large number', (spec, negative, zero, large) => {
    const f = fmt(spec), usd = { prefix: '$' };
    expect(cellText(-1234.5678, f, 'en-US', usd)).toBe(negative);
    expect(cellText(0, f, 'en-US', usd)).toBe(zero);
    // No sign the bare cell would not show: -0, and a negative that rounds to zero.
    expect(cellText(-0, f, 'en-US', usd)).toBe(zero);
    if (spec !== 'auto' && !spec.startsWith('compact') && spec !== 'plain') expect(cellText(-0.00001, f, 'en-US', usd)).toBe(zero);
    expect(cellText(-2.5e15, f, 'en-US', usd)).toBe(large);
  });

  it('moves a U+2212 minus and the direction marks RTL locales write with the sign, in logical order', () => {
    expect(cellText(-1234, fmt('int'), 'fi-FI', { prefix: '€' })).toBe(`\u2212€${formatNumber(1234, fmt('int'), 'fi-FI')}`);
    for (const locale of ['fa-IR', 'ar-EG', 'he-IL', 'ps']) {
      const bare = formatNumber(-1234, fmt('int'), locale), unsigned = formatNumber(1234, fmt('int'), locale);
      const parts = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).formatToParts(-1234);
      const lead = parts.slice(0, parts.findIndex(p => p.type === 'integer')).map(p => p.value).join('');
      // The sign, with its marks, is everything before the digits; the same number without a sign follows it.
      expect(lead).toContain(parts.find(p => p.type === 'minusSign')!.value);
      expect(lead.length, locale).toBeGreaterThan(1);
      expect(bare).toBe(lead + unsigned);
      expect(cellText(-1234, fmt('int'), locale, { prefix: '$', suffix: ' x' }), locale).toBe(`${lead}$${unsigned} x`);
    }
  });

  it('never doubles or loses a sign: without the two texts, every cell is its bare text', () => {
    // Private-use marks no locale writes, so removing them leaves exactly what the format wrote.
    const P = '\ue000', S = '\ue001';
    let moved = 0, inside = 0;
    for (const locale of LOCALES) for (const spec of FORMATS) for (const value of VALUES) {
      const f = fmt(spec), bare = formatNumber(value, f, locale), text = cellText(value, f, locale, { prefix: P, suffix: S });
      const where = `${locale} ${spec} ${value}`;
      expect(text.replace(P, '').replace(S, ''), where).toBe(bare);
      expect(text.endsWith(S), where).toBe(true);
      expect(cellText(value, f, locale, { suffix: S }), where).toBe(bare + S);
      const unsigned = formatNumber(-value, f, locale);
      if (value < 0 && bare !== unsigned && bare.endsWith(unsigned)) {
        // The sign leads: it stays in front of the prefix, and the number after the prefix has none.
        expect(text, where).toBe(bare.slice(0, bare.length - unsigned.length) + P + unsigned + S);
        moved++;
      } else {
        // Nothing to move (not negative, rounds to zero), or the locale writes the sign inside the text: as written.
        expect(text, where).toBe(P + bare + S);
        if (value < 0 && bare !== unsigned) inside++;
      }
    }
    expect(moved).toBeGreaterThan(1000);
    // Only sw (compact) and blo (percent) write the sign inside; an ICU without them has none.
    expect(inside).toBeLessThan(60);
  });

  it('leaves a sign the locale writes inside the text where the locale put it', () => {
    const f = fmt('compact'), bare = formatNumber(-1234, f, 'sw'), unsigned = formatNumber(1234, f, 'sw');
    // Swahili: "elfu -1.2". Where an ICU writes the sign first instead, it moves like any other.
    const text = cellText(-1234, f, 'sw', { prefix: '$', suffix: '/=' });
    expect(text).toBe(bare.endsWith(unsigned) ? `${bare.slice(0, bare.length - unsigned.length)}$${unsigned}/=` : `$${bare}/=`);
    expect(text.replace('$', '').replace('/=', '')).toBe(bare);
  });
});

describe('unit texts', () => {
  it('keeps spaces inside a text, drops a blank one, and counts characters, not UTF-16 units', () => {
    expect(unitText(' %')).toBe(' %');
    expect(unitText('$ ')).toBe('$ ');
    for (const blank of [undefined, null, '', ' ', ' \t\u00a0 ']) expect(unitText(blank)).toBeUndefined();
    expect(unitText('a\r\nb\rc')).toBe('a\nb\nc');
    expect(MAX_UNIT_LENGTH).toBe(16);
    expect(unitFits('x'.repeat(16))).toBe(true);
    expect(unitFits('x'.repeat(17))).toBe(false);
    expect(unitFits('😀'.repeat(16))).toBe(true);
    expect(unitFits('😀'.repeat(17))).toBe(false);
    expect(unitFits('x'.repeat(100_000))).toBe(false);
  });

  it('reads a column\'s units from the page, dropping what the renderer refuses', () => {
    expect(cellUnits('$', ' %')).toEqual({ prefix: '$', suffix: ' %' });
    expect(cellUnits('$', undefined)).toEqual({ prefix: '$' });
    expect(cellUnits(' ', ' per year')).toEqual({ suffix: ' per year' });
    expect(cellUnits(undefined, undefined)).toBeUndefined();
    expect(cellUnits('', '   ')).toBeUndefined();
    expect(cellUnits('x'.repeat(17), 'ok')).toEqual({ suffix: 'ok' });
    expect(cellUnits('x'.repeat(17), null)).toBeUndefined();
  });

  it('builds rows with units on numbers only: not on an error cell or a string cell, and outside the text budget', () => {
    const output = new StringOutput();
    const t = generatedTable({ count: 2, shown: [0, 1], cells: [
      [{ kind: 'value', value: -5 }, { kind: 'value', value: -1234.5 }, { kind: 'string', value: 'Rent' }],
      [{ kind: 'value', value: 7 }, { kind: 'error', message: 'x' }, { kind: 'string', value: 'Pay' }],
    ], end: { kind: 'until' } }, [{ kind: 'int' }, { kind: 'int' }, { kind: 'auto' }], 'en-US', 5, true, undefined, output, undefined, [{ suffix: ' yr' }, { prefix: '$', suffix: ' net' }, { prefix: '#' }]);
    expect(t.rows.map(r => r.children!.map(c => (c as { children: string[] }).children[0]))).toEqual([['-5 yr', '-$1,235 net', 'Rent'], ['7 yr', '⚠ x', 'Pay']]);
    expect(t.rows[1]!.children![1]).toEqual({ tag: 'td', props: { className: ['active-error'] }, children: ['⚠ x'] });
    // Only the two Calc strings are retained text.
    expect(output.retainedBytes).toBe(7);
  });
});

describe('::col prefix and suffix', () => {
  it('renders the texts in the cells and carries them on the header cells, with no messages', () => {
    const r = render(table('::col[Year]{value=row.year suffix=" yr"}\n::col[Net]{value=row.net format=int prefix="$"}\n::col[Net, exact]{value=row.net format=fixed:2 prefix="$" suffix=" net"}\n::col[Share]{value=row.share format=fixed:1 suffix=" %"}'));
    expect(r.messages).toEqual([]);
    const d = dom(r.html);
    expect([...d.querySelectorAll('thead th')].map(th => [th.textContent, th.getAttribute('data-active-cell-prefix'), th.getAttribute('data-active-cell-suffix'), th.getAttribute('data-active-format')])).toEqual([
      ['Year', null, ' yr', null], ['Net', '$', null, 'int'], ['Net, exact', '$', ' net', 'fixed:2'], ['Share', null, ' %', 'fixed:1'],
    ]);
    expect(cells(r.html)).toEqual([
      ['0 yr', '$1,235', '$1,234.50 net', '55.5 %'],
      ['1 yr', '-$266', '-$266.00 net', '15.5 %'],
      ['2 yr', '-$1,767', '-$1,766.50 net', '-24.5 %'],
    ]);
    // The first column is still each row's header cell, and the units are plain text: no aria attributes, no markup.
    const first = d.querySelector('tbody tr')!;
    expect([...first.children].map(c => [c.tagName, c.getAttribute('scope'), c.childNodes.length, c.firstChild!.nodeType])).toEqual([['TH', 'row', 1, 3], ['TD', null, 1, 3], ['TD', null, 1, 3], ['TD', null, 1, 3]]);
    expect(r.html).not.toMatch(/aria-description|aria-describedby/);
    // The cell that reads -0.004 with two digits shows no sign, with or without units.
    expect(cells(render(table('::col[Item]{value=row.name}\n::col[Amount]{value=row.amount format=fixed:2 prefix="$"}\n::col[Bare]{value=row.amount format=fixed:2}', 'rows=items limit=5')).html)).toEqual([
      ['Pay', '$3,000.00', '3,000.00'], ['Rent', '-$1,234.50', '-1,234.50'], ['Rounding', '$0.00', '0.00'],
    ]);
  });

  it('applies to every shown row with until= and every=, and leaves the row count alone', () => {
    const cols = '::col[Year]{value=row.year suffix=" yr"}\n::col[Net]{value=row.net format=int prefix="$"}';
    expect(cells(render(table(cols, 'from=y0 next="step(row)" until="row.year >= years" limit=10')).html)).toEqual([['0 yr', '$1,235'], ['1 yr', '-$266'], ['2 yr', '-$1,767'], ['3 yr', '-$3,267']]);
    expect(cells(render(table(cols, 'from=y0 next="step(row)" until="row.year >= 7" limit=10 every=3')).html)).toEqual([['0 yr', '$1,235'], ['3 yr', '-$3,267'], ['6 yr', '-$7,769'], ['7 yr', '-$9,269']]);
    // sortBy reads values, not the text.
    expect(cells(render(table(cols, 'from=y0 next="step(row)" limit=3 sortBy=row.net')).html)).toEqual([['2 yr', '-$1,767'], ['1 yr', '-$266'], ['0 yr', '$1,235']]);
  });

  it('shows a failing cell without its units', () => {
    const r = render(table('::col[Year]{value=row.year}\n::col[Per year]{value="row.net / row.year" format=int prefix="$" suffix=" a year"}'));
    expect(cells(r.html)).toEqual([['0', '⚠ division by zero'], ['1', '-$266 a year'], ['2', '-$883 a year']]);
    expect(r.messages.map(m => [m.line, m.message])).toEqual([[10, 'table "Net by year", column "Per year" (row 1): division by zero']]);
  });

  it.each([
    ['prefix="#"', 'prefix'],
    ['suffix=" (name)"', 'suffix'],
    ['prefix="#" suffix="!"', 'prefix'],
    ['format=int prefix="#"', 'format'],
  ])('refuses %s on a string column, as format is refused', (attrs, name) => {
    const body = table(`::col[Item]{value=row.name ${attrs}}\n::col[Amount]{value=row.amount}`, 'rows=items limit=5');
    const message = `table "Net by year", column "Item": ${name} requires a number`;
    expect(messages(body)).toEqual([[9, 'error', message]]);
    expect(dom(render(body).html).querySelector('.active-error')!.textContent).toBe(`⚠ ${message}`);
  });

  it('allows 16 characters and refuses 17, naming the column and the limit; an astral character is one', () => {
    const col = (attr: string) => table(`::col[Year]{value=row.year}\n::col[Net]{value=row.net format=int ${attr}}`);
    expect(messages(col('suffix=" USD per month x"'))).toEqual([]);
    expect(cells(render(col('suffix=" USD per month x"')).html)[0]).toEqual(['0', '1,235 USD per month x']);
    expect(messages(col('suffix=" USD per month xy"'))).toEqual([[10, 'error', 'column "Net": suffix can have at most 16 characters']]);
    expect(messages(col(`prefix="${'x'.repeat(17)}"`))).toEqual([[10, 'error', 'column "Net": prefix can have at most 16 characters']]);
    expect(dom(render(col(`prefix="${'x'.repeat(17)}"`)).html).querySelector('.active-error')!.textContent).toBe('⚠ column "Net": prefix can have at most 16 characters');
    expect(messages(col(`prefix="${'😀'.repeat(16)}"`))).toEqual([]);
    expect(messages(col(`prefix="${'😀'.repeat(17)}"`))).toEqual([[10, 'error', 'column "Net": prefix can have at most 16 characters']]);
  });

  it('treats an empty or whitespace-only text as absent', () => {
    const r = render(table('::col[Year]{value=row.year prefix="" suffix}\n::col[Net]{value=row.net format=int prefix="  " suffix=" "}'));
    expect(r.messages).toEqual([]);
    expect(cells(r.html)[0]).toEqual(['0', '1,235']);
    expect(r.html).not.toMatch(/data-active-cell-(prefix|suffix)/);
    // A blank text on a string column is no unit, so there is nothing to refuse.
    expect(messages(table('::col[Item]{value=row.name prefix=" "}', 'rows=items limit=5'))).toEqual([]);
  });

  it('keeps the texts literal: no Markdown, math, placeholders or markup, escaped in the cell and the attribute', () => {
    const r = render(table(`::col[Year]{value=row.year}\n::col[Net]{value=row.net format=int prefix='<b>&"' suffix="*{{years}}$x$"}`));
    expect(r.messages).toEqual([]);
    expect(r.html).toContain('data-active-cell-prefix="<b>&#x26;&#x22;"');
    expect(r.html).toContain('<td>&#x3C;b>&#x26;"1,235*{{years}}$x$</td>');
    const d = dom(r.html);
    expect(d.querySelector('tbody b, tbody em, tbody .katex, tbody output')).toBeNull();
    const head = d.querySelectorAll<HTMLElement>('thead th')[1]!;
    expect([head.dataset.activeCellPrefix, head.dataset.activeCellSuffix]).toEqual(['<b>&"', '*{{years}}$x$']);
    expect(cells(r.html)[1]).toEqual(['1', '-<b>&"266*{{years}}$x$']);
  });

  it('uses the document locale for the number and its sign', () => {
    const body = table('::col[Year]{value=row.year}\n::col[Net]{value=row.net format=int prefix="€"}');
    expect(cells(render(body, 'fi-FI').html)[2]).toEqual(['2', `\u2212€${formatNumber(1767, fmt('int'), 'fi-FI')}`]);
    const rtl = formatNumber(-1767, fmt('int'), 'fa-IR'), unsigned = formatNumber(1767, fmt('int'), 'fa-IR');
    expect(cells(render(body, 'fa-IR').html)[2]![1]).toBe(`${rtl.slice(0, rtl.length - unsigned.length)}€${unsigned}`);
  });

  it('takes no table-wide default and stays off the charts and other directives', () => {
    expect(messages(table('::col[Year]{value=row.year}', 'from=y0 next="step(row)" limit=3 prefix="$"'))).toEqual([[8, 'error', 'table accepts only from, next, rows, until, limit, every, format, sortBy, order and caption']]);
    expect(messages(':::line[Net]{from=y0 next="step(row)" limit=3}\n::series[Net]{value=row.net prefix="$"}\n:::\n')).toEqual([[9, 'error', 'each series needs value= with a calc expression over row, and optionally color= and show=']]);
    expect(messages(':::bars[Net]{from=y0 next="step(row)" limit=3}\n::bar[Year {{row.year}}]{value=row.net suffix=" %"}\n:::\n')).toEqual([[9, 'error', 'the ::bar line needs value= with a calc expression over row, and optionally color= and show=']]);
    expect(messages(':::bars[Net]\n::bar[Now]{value=years prefix="$"}\n:::\n')).toEqual([[8, 'error', 'each bar needs value= with a calc expression, and optionally color= and show=']]);
    // :value has no units: the attributes change nothing there, as before.
    const value = render(':value[y0.net]{format=int prefix="$" suffix=" %"}');
    expect(dom(value.html).querySelector('output')!.textContent).toBe('1,235');
    // ::col outside a table is not a directive of its own.
    expect(render('::col[Net]{value=years prefix="$"}').html).toContain('<p>::col[Net]{value=years prefix="$"}</p>');
  });
});

describe('caption=hidden', () => {
  const cols = '::col[Year]{value=row.year}\n::col[Net]{value=row.net format=int}';

  it('keeps the title as the caption and the accessible name, for assistive technology only', () => {
    const r = render(table(cols, 'from=y0 next="step(row)" limit=3 caption=hidden'));
    expect(r.messages).toEqual([]);
    const box = dom(r.html).querySelector<HTMLElement>('.active-table')!;
    const caption = box.querySelector('caption')!;
    expect([caption.className, caption.textContent, caption.hidden, caption.getAttribute('aria-hidden')]).toEqual(['active-chart-title active-visually-hidden', 'Net by year', false, null]);
    expect(caption.parentElement!.firstElementChild).toBe(caption);
    const scroll = box.querySelector('.active-table-scroll')!;
    expect([scroll.getAttribute('role'), scroll.getAttribute('tabindex'), scroll.getAttribute('aria-label')]).toEqual(['region', '0', 'Net by year']);
    // Nothing else changes: the same HTML as the shown caption, but for the class.
    const shown = render(table(cols));
    expect(dom(shown.html).querySelector('caption')!.className).toBe('active-chart-title');
    expect(r.html.replace(' active-visually-hidden', '')).toBe(shown.html);
  });

  it('still needs a title', () => {
    expect(messages(`:::table{from=y0 next="step(row)" limit=3 caption=hidden}\n${cols}\n:::\n`)).toEqual([[8, 'error', 'table needs a nonempty bracket title, e.g. :::table[Year by year]']]);
  });

  it.each([
    ['caption=none', 'none'], ['caption=shown', 'shown'], ['caption=Hidden', 'Hidden'], ['caption=""', ''], ['caption', ''], ['caption="hidden "', 'hidden '],
  ])('refuses %s, naming the one value', (attr, value) => {
    const message = `unknown caption "${value}" (use caption=hidden to keep the title for screen readers only, or leave caption out to show it)`;
    const r = render(table(cols, `from=y0 next="step(row)" limit=3 ${attr}`));
    expect(r.messages.map(m => [m.line, m.severity, m.message])).toEqual([[8, 'error', message]]);
    expect(dom(r.html).querySelector('.active-error')!.textContent).toBe(`⚠ ${message}`);
  });

  it('is a table attribute only', () => {
    expect(messages(':::line[Net]{from=y0 next="step(row)" limit=3 caption=hidden}\n::series[Net]{value=row.net}\n:::\n')).toEqual([[8, 'error', 'line accepts only from, next, rows, until, limit, every, format, min, max, x, xformat and xlabel']]);
    expect(messages(':::bars[Net]{from=y0 next="step(row)" limit=3 caption=hidden}\n::bar[Y]{value=row.net}\n:::\n')).toEqual([[8, 'error', 'a generated bars chart accepts only from, next, rows, until, limit, every, labels, format, max, direction and stack']]);
  });
});
