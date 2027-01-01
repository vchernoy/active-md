import { describe, expect, it, vi } from 'vitest';
import * as calc from '@vchernoy/calc';
import { renderActive, substitute, placeholders, mathBinding, katexSettings } from '../src/index.js';
import katex from 'katex';

const value = (n: number) => [{ kind: 'value' as const, value: n }];
const doc = (binding: string) => '```calc\nfinal = 43178.5\n```\n\n$' + binding + '$';
describe('formatted math placeholders', () => {
  it('keeps unformatted substitution byte-identical and separates optional specs', () => {
    expect(substitute('{{final}}', value(43178.5), 'ru-RU')).toBe('{43178.5}');
    expect(substitute('{{final | fixed:2}}', value(43178.5), 'en-US')).toBe('{43{,}178.50}');
    expect(substitute('{{final | fixed:2}}', value(43178.5), 'ru-RU')).toBe('{43\\,178{,}50}');
    expect(placeholders('{{final | fixed:2}} + {{round(final, 2)}}')).toEqual(['final', 'round(final, 2)']);
  });
  it('gives the format as written, and leaves a | inside braces to the expression (#866)', () => {
    const block = '{ s = "a|b"; if s == "a|b" then n else 0 }';
    expect(mathBinding('n')).toEqual({ expression: 'n' });
    expect(mathBinding(' n |  fixed:2 ')).toEqual({ expression: 'n', format: { kind: 'fixed', digits: 2 }, spec: 'fixed:2' });
    expect(mathBinding('n | auto')).toEqual({ expression: 'n', format: { kind: 'auto' }, spec: 'auto' });
    expect(mathBinding(`${block} | pct`)).toEqual({ expression: block, format: { kind: 'pct', digits: 0 }, spec: 'pct' });
    expect(mathBinding(block)).toEqual({ expression: block });
  });
  it.each([['n |', 'expected expression | format'], ['| int', 'expected expression | format'], ['n | int | int', 'use one | format separator'], ['n | nope', expect.stringMatching(/^unknown format "nope"/)]])('has no format for %s', (source, problem) => {
    expect(mathBinding(source)).toEqual({ expression: source.split('|')[0]!.trim(), problem });
  });
  it('formats fixed exactly like fixed:0 in math and prose', () => {
    expect(substitute('{{final | fixed}}', value(43178.5), 'en-US')).toBe('{43{,}179}');
    const result = renderActive(doc('{{final | fixed}}') + '\n\n:value[final]{format=fixed}', { locale: 'en-US' });
    expect(result.messages).toEqual([]);
    expect(result.html).toContain('>43,179</output>');
  });
  it.each(['auto', 'int', 'fixed:0', 'fixed:2', 'percent:1'])('accepts the same %s format as value bindings', spec => {
    const result = substitute(`{{final | ${spec}}}`, value(43178.5), 'en-US');
    expect(() => katex.renderToString(result, { throwOnError: true })).not.toThrow();
    expect(result).not.toContain('color{red}');
  });
  it('escapes percent and locale decimal commas as TeX', () => {
    expect(substitute('{{x | percent:1}}', value(0.085), 'en-US')).toBe('{8.5\\%}');
    expect(substitute('{{x | percent:1}}', value(0.085), 'ru-RU')).toBe('{8{,}5\\,\\%}');
  });
  it('escapes every TeX special character from formatted text', () => {
    const spy = vi.spyOn(calc, 'formatNumber').mockReturnValue('1\\{}$&#_^~%,');
    try {
      const result = substitute('{{x | int}}', value(1), 'en-US');
      expect(result).toBe('{1\\backslash{}\\{\\}\\$\\&\\#\\_\\text{\\textasciicircum}\\text{\\textasciitilde}\\%{,}}');
      expect(() => katex.renderToString(result, { throwOnError: true })).not.toThrow();
    } finally { spy.mockRestore(); }
  });
  it.each(['final | bogus', 'final | fixed:99', 'final |', '| int', 'final | int | fixed:2', 'final || int', 'round(final | 2)'])('rejects malformed format/expression boundaries: %s', source => {
    const result = renderActive(doc(`{{${source}}}`), { locale: 'en-US' });
    expect(result.html).toContain('?');
    expect(result.html).toContain('mathcolor="red"');
    expect(result.messages).toEqual(expect.arrayContaining([expect.objectContaining({ severity: 'error', line: 5, column: 1 })]));
    expect(mathBinding(source).problem || result.messages.length).toBeTruthy();
  });
  it('reports a bad expression even when its format is valid', () => {
    const result = renderActive(doc('{{missing | fixed:2}}'));
    expect(result.messages[0]).toMatchObject({ severity: 'error', line: 5, column: 1 });
    expect(result.html).toContain('mathcolor="red"');
  });
  it('server MathML uses the safely formatted TeX', () => {
    const result = renderActive(doc('{{final | fixed:2}}'), { locale: 'en-US' });
    expect(result.messages).toEqual([]);
    expect(result.html).toContain('{43{,}178.50}');
  });
  // #391: a compact word is one \text{…} run, combining marks included, so Arabic and Devanagari words shape as words.
  it('writes each run of non-numeric characters as one text group (#391)', () => {
    expect(substitute('{{x | compact}}', value(1234567), 'ar-EG')).toBe('{\\text{١٫٢}\\,\\text{مليون}}');
    expect(substitute('{{x | compact}}', value(1234), 'hi-IN')).toBe('{1.2\\,\\text{हज़ार}}');
    expect(substitute('{{x | compact}}', value(1234567), 'ru-RU')).toBe('{1{,}2\\,\\text{млн}}');
    expect(substitute('{{x | compact}}', value(1234567), 'de-DE')).toBe('{1{,}2\\,\\text{Mio}.}');
    expect(substitute('{{x | compact}}', value(1234567), 'ja-JP')).toBe('{120\\text{万}}');
  });
  const LOCALES = ['ar-EG', 'hi-IN', 'ru-RU', 'ja-JP', 'de-DE', 'fr-FR'];
  it.each(LOCALES.flatMap(locale => ['compact', 'plain'].map(spec => [locale, spec])))('renders %s %s math with no messages and one text run per word (#391)', (locale, spec) => {
    for (const n of [1234, 1234567, 0.5, 1.2e-7, 3e20]) {
      const result = renderActive('```calc\nx = ' + n + '\n```\n\n$ {{x | ' + spec + '}} $', { locale });
      expect(result.messages, `${n}`).toEqual([]);
      expect(result.html).not.toContain('mathcolor="red"');
      const shown = calc.formatNumber(n, calc.parseFormat(spec) as calc.Format, locale);
      // Words: runs of characters that are neither ASCII digits, ".", signs, TeX specials nor spaces.
      const words = shown.match(/[^0-9.+\-\s,%\\{}$&#_^~]+/gu) ?? [];
      const tex = substitute('{{x | ' + spec + '}}', value(n), locale);
      expect(tex.match(/\\text\{/g)?.length ?? 0, tex).toBe(words.length);
      const html = katex.renderToString(tex, katexSettings(false, 'htmlAndMathml'));
      const mtext = [...html.matchAll(/<mtext>([^<]*)<\/mtext>/g)].map(m => m[1]).filter(t => t!.trim());
      expect(mtext, tex).toEqual(words);
      // The HTML side keeps each word in one span, so the browser shapes it as a word.
      const htmlSide = html.slice(html.indexOf('class="katex-html"'));
      for (const word of words) expect(htmlSide, word).toContain(`>${word}<`);
    }
  });
});

describe('compact scientific notation in math (#402 review)', () => {
  it('sets an exponent sign as an ordinary symbol, not a binary minus', () => {
    const tex = (n: number, locale = 'en-US') => substitute('{{x | compact}}', [{ kind: 'value', value: n }], locale);
    expect(tex(1.2e-7)).toContain('1.2\\text{E}{-}7');
    expect(tex(1.2e-7, 'de-DE')).toContain('1{,}2\\text{E}{-}7');
    // A leading minus stays a plain sign, and a positive exponent has none.
    expect(tex(-1.2e-7)).toContain('-1.2\\text{E}{-}7');
    expect(tex(3e20)).toContain('3\\text{E}20');
    expect(tex(-1234567)).toContain('-1.2\\text{M}');
    const html = katex.renderToString('{1.2\\text{E}{-}7}', katexSettings(false, 'htmlAndMathml'));
    expect(html).not.toContain('mbin');
  });
});



describe('localized power notation in math (#408)', () => {
  it.each([1.2e-7, -1.2e-7, 3e20])('renders fa-IR scientific %s with a superscript and localized digits', n => {
    const tex = substitute('{{x | compact}}', value(n), 'fa-IR');
    expect(tex).toContain('\\times \\text{۱۰}^{');
    const html = katex.renderToString(tex, katexSettings(false, 'htmlAndMathml'));
    expect(html).toContain('<msup>');
    expect(html).toContain('class="msupsub"');
    const [mantissa, exponent] = calc.formatNumber(n, { kind: 'compact', digits: 2 }, 'fa-IR').split('×۱۰^');
    expect(html).toContain(`<mtext>${mantissa}</mtext>`);
    expect(html).toContain(`<mtext>${exponent}</mtext>`);
    const result = renderActive('~~~calc\nx = ' + n + '\n~~~\n\n${{x | compact}}$', { locale: 'fa-IR' });
    expect(result.messages).toEqual([]);
    expect(result.html).toContain('<msup>');
  });
});


it.each(['text', 'operatorname', 'fbox'])('preserves localized scientific text inside \\%s (#408)', command => {
  const tex = substitute('\\' + command + '{Shown {{x | compact}}}', value(1.2e-7), 'fa-IR');
  expect(tex).not.toContain('\\times');
  expect(() => katex.renderToString(tex, { ...katexSettings(false), throwOnError: true })).not.toThrow();
  expect(tex).toContain('textasciicircum');
});


it.each(['underbar', 'llap', 'rlap', 'clap'])('preserves scientific text in macro-expanded \\%s (#408)', command => {
  const tex = substitute('\\' + command + '{Shown {{x | compact}}}', value(1.2e-7), 'fa-IR');
  const html = katex.renderToString(tex, { ...katexSettings(false), throwOnError: true });
  expect(html).not.toContain('<msup>');
  expect(html).toContain(calc.formatNumber(1.2e-7, { kind: 'compact', digits: 2 }, 'fa-IR') + '</mtext>');
});
