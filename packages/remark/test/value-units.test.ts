import { formatNumber, parseFormat, type Format } from '@vchernoy/calc';
import { describe, expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const CALC = '```calc\ninput a = 5 in 0..10\nb = a - 10\nlabel = "Plan"\n```\n\n';
const render = (body: string, locale = 'en-US') => renderActive(CALC + body, { locale });
const messages = (body: string) => render(body).messages.map(m => [m.line, m.severity, m.message]);
const output = (html: string) => {
  const m = /aria-live="polite">(.*?)<\/output>/.exec(html);
  return m ? m[1]!.replace(/&#x3C;/g, '<').replace(/&#x26;/g, '&').replace(/&#x22;/g, '"') : undefined;
};

// #635: prefix and suffix on :value, with the rules of a table column's units (#607).
describe(':value prefix and suffix', () => {
  it('puts the units around the number, the sign before the prefix', () => {
    const r = render('Net: :value[b]{prefix="$"}, rate :value[a]{format=fixed:1 suffix=" %"}');
    expect(r.messages).toEqual([]);
    const outputs = [...r.html.matchAll(/aria-live="polite">(.*?)<\/output>/g)].map(m => m[1]);
    expect(outputs).toEqual(['-$5', '5.0 %']);
    expect(r.html).toContain('data-active-value-prefix="$"');
    expect(r.html).toContain('data-active-value-suffix=" %"');
  });

  it('keeps the sign rules of a locale', () => {
    const fmt = parseFormat('int') as Format;
    const signed = formatNumber(-5, fmt, 'fa-IR'), unsigned = formatNumber(5, fmt, 'fa-IR');
    expect(output(render(':value[b]{format=int prefix="€"}', 'fa-IR').html)).toBe(`${signed.slice(0, signed.length - unsigned.length)}€${unsigned}`);
  });

  it('keeps literal text as text', () => {
    const r = render(':value[a]{prefix=\'<b>\' suffix=" &"}');
    // The text node is escaped; the attribute value stays quoted text.
    expect(r.html).toContain('>&#x3C;b>5 &#x26;</output>');
    expect(output(r.html)).toBe('<b>5 &');
  });

  it('ignores whitespace-only units, as on a column', () => {
    const r = render(':value[a]{prefix=" "}');
    expect(r.messages).toEqual([]);
    expect(output(r.html)).toBe('5');
    expect(r.html).not.toContain('data-active-value-prefix');
  });

  it('refuses units on a string and units longer than 16 characters', () => {
    expect(messages(':value[label]{prefix="$"}')).toEqual([[7, 'error', 'prefix requires a number']]);
    expect(messages(':value[label]{suffix=" yr"}')).toEqual([[7, 'error', 'suffix requires a number']]);
    expect(messages(`:value[a]{suffix="${'x'.repeat(17)}"}`)).toEqual([[7, 'error', 'suffix can have at most 16 characters']]);
    expect(messages(`:value[a]{suffix="${'x'.repeat(16)}"}`)).toEqual([]);
  });

  it('shows an error without units', () => {
    const r = render('```calc\nc = 1 / 0\n```\n\n:value[c]{prefix="$"}');
    expect(output(r.html)).toMatch(/^⚠ /);
  });

  it('warns about other attributes and still renders the value', () => {
    const r = render(':value[a]{format=int style="color:red" size=2}');
    expect(r.messages.map(m => [m.severity, m.message])).toEqual([['warning', 'value accepts only format, prefix, suffix, good and bad; "style", "size" are ignored']]);
    expect(output(r.html)).toBe('5');
    expect(messages(':value[a]{good="a > 3" bad="a > 9"}')).toEqual([]);
  });

  it('reports unit and attribute problems inside a hidden block too', () => {
    expect(messages(':::when[a > 100]\n:value[label]{prefix="$" style="x"}\n:::')).toEqual([
      [8, 'warning', 'value accepts only format, prefix, suffix, good and bad; "style" is ignored'],
      [8, 'error', 'prefix requires a number'],
    ]);
  });
});
