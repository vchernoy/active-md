import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { mathBinding, placeholders, renderActive, scanPlaceholders, substitute } from '../src/index.js';

const format = { kind: 'fixed', digits: 2 };
const expression = 'if s == "a|}b" then n else 0';
const calc = '```calc\ns = "a|}b"\nn = 7\ninput x = 1\n```\n\n';
const render = (body: string) => renderActive(calc + body, { locale: 'en-US' });

describe('Calc strings in placeholders (#873)', () => {
  it.each([
    expression,
    'if s == "a|b" then n else 0',
    'if s == "{" then n else 0',
    'if s == "}}" then n else 0',
    String.raw`if s == "a\"|}b" then n else 0`,
    String.raw`if s == "a\\" then n else 0`,
    '{ t = "a|}}"; if t == "a|}}" then { q = n; q } else 0 }',
    'if s == "{ fake: 1 | };" then n else ({ v: n }.v)',
  ])('finds the format and exactly one placeholder for %s', expr => {
    const source = expr + ' | fixed:2';
    expect(mathBinding(source)).toEqual({ expression: expr, format, spec: 'fixed:2' });
    expect(mathBinding(expr)).toEqual({ expression: expr });
    const text = 'a {{ ' + source + ' }} and {{n}}';
    for (const escapes of [false, true]) {
      const scan = scanPlaceholders(text, { escapes });
      expect(scan.unclosed).toBeUndefined();
      expect(scan.malformed).toBeUndefined();
      expect(scan.matches.map(m => m.source.trim())).toEqual([source, 'n']);
      expect(scan.matches.map(m => text.slice(m.start, m.end))).toEqual(['{{ ' + source + ' }}', '{{n}}']);
    }
    expect(placeholders(text)).toEqual([expr, 'n']);
  });

  it('does not apply string rules to literal quotes around a placeholder or to TeX block shapes', () => {
    expect(placeholders('"{{n}}" then {{n}}')).toEqual(['n', 'n']);
    expect(scanPlaceholders('A "{{n}}"', { escapes: true }).parts).toEqual(['A "', expect.objectContaining({ source: 'n' }), '"']);
    // A semicolon or a record-shaped brace inside a string does not make structural TeX braces a block.
    expect(scanPlaceholders(String.raw`{{a^{2} "; { fake:"}}`).matches).toEqual([]);
    expect(scanPlaceholders(String.raw`\sqrt{{a^{2}}} + {{n}}`).matches.map(m => m.source)).toEqual(['n']);
  });

  it('takes a quote in a comment for no string', () => {
    expect(mathBinding('n // 5" | fixed:2')).toEqual({ expression: 'n // 5"', format, spec: 'fixed:2' });
    expect(mathBinding('if s == "//|" then n // 5"\n else "a|b" == s | fixed:2').spec).toBe('fixed:2');
  });

  it('still diagnoses two real format separators and an unterminated string', () => {
    expect(mathBinding(expression + ' | fixed:2 | int')).toEqual({ expression, problem: 'use one | format separator' });
    const unterminated = 'if s == "a|b then n else 0';
    expect(mathBinding(unterminated)).toEqual({ expression: unterminated });
    expect(scanPlaceholders('{{ ' + unterminated + ' }}').matches.map(m => m.source.trim())).toEqual([unterminated]);
    expect(scanPlaceholders('{{ "a}b" ', { escapes: true }).unclosed).toEqual(0);
  });

  it('keeps the scan linear when many TeX candidates with quoted braces fall back', () => {
    const text = '{{"a|}{"'.repeat(20_000) + '}x'.repeat(40_000);
    const started = performance.now();
    expect(scanPlaceholders(text).matches).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('renders a quoted string in a constant control label and a formatted comparison in math without warnings', () => {
    const binding = '{{ ' + expression + ' | fixed:2 }}';
    const result = render('::edit[Label {{ "a|}b" }}]{input=x}\n\n$' + binding + '$');
    expect(result.messages).toEqual([]);
    const doc = new JSDOM(result.html).window.document;
    expect(doc.querySelector('.active-input-label')?.textContent).toBe('Label a|}b');
    expect(doc.querySelector('.active-math')?.getAttribute('data-active-tex')).toBe(binding);
    expect(doc.querySelector('.active-math')?.textContent).toContain('{7.00}');
    expect(substitute(binding, [{ kind: 'value', value: 12 }], 'en-US')).toBe('{12.00}');
  });

  it('renders nested blocks, escaped quotes, and strings as literal label output', () => {
    const block = String.raw`{{ { t = "a\"|}}"; if t == "a\"|}}" then n else 0 } | fixed:2 }}`;
    const result = render('::edit[Label {{ "a|{{b}}" }} and {{ "a\\\"|}}b" }}]{input=x}\n\n$' + block + '$');
    const doc = new JSDOM(result.html).window.document;
    expect(result.messages).toEqual([]);
    expect(doc.querySelector('.active-input-label')?.textContent).toBe('Label a|{{b}} and a"|}}b');
    expect(doc.querySelector('.active-math')?.textContent).toContain('{7.00}');
  });

  it('retains the format and the entire expression in a live chart label', () => {
    const live = 'if s == "a|}b" then x else 0';
    const result = render(':::bars[Title]\n::bar[Live {{ ' + live + ' | fixed:2 }}]{value=1}\n:::');
    const doc = new JSDOM(result.html).window.document;
    expect(result.messages).toEqual([]);
    const value = doc.querySelector('.active-chart-label .active-value');
    expect(value?.getAttribute('data-active-value')).toEqual(live);
    expect(value?.getAttribute('data-active-format')).toEqual('fixed:2');
    expect(value?.textContent).toEqual('1.00');
  });

  it.each([
    [expression + ' | fixed:2 | int', 'use one | format separator'],
    ['if s == "a|b then n else 0', 'unterminated string literal'],
    [String.raw`if s == "a\q|}" then n else 0`, 'invalid JSON escape'],
  ])('diagnoses %s at the label and at the formula', (bad, message) => {
    const binding = '{{ ' + bad + ' }}';
    const result = render('::edit[Label ' + binding + ']{input=x}\n\n$' + binding + '$');
    expect(result.messages).toEqual([
      expect.objectContaining({ line: 7, column: 1, severity: 'error', message: expect.stringContaining(message) }),
      expect.objectContaining({ line: 9, column: 1, severity: 'error', message: expect.stringContaining(message) }),
    ]);
  });
});
