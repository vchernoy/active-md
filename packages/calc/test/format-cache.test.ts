import { afterEach, expect, it, vi } from 'vitest';
import { formatNumber, parseFormat, parseUserNumber, type Format } from '../src/index.js';

afterEach(() => { vi.restoreAllMocks(); });

const fmt = (spec: string): Format => {
  const f = parseFormat(spec);
  if (typeof f === 'string') throw new Error(f);
  return f;
};

it('reuses one formatter per locale and format across many numbers (#485)', () => {
  const made = vi.spyOn(Intl, 'NumberFormat');
  const f = fmt('fixed:2');
  formatNumber(1, f, 'de-DE');
  const afterFirst = made.mock.calls.length;
  for (let i = 0; i < 500; i++) formatNumber(i * 1.5, f, 'de-DE');
  expect(made.mock.calls.length).toBe(afterFirst);
});

it('keeps formats and locales apart', () => {
  expect(formatNumber(1234.5, fmt('fixed:1'), 'en-US')).toBe('1,234.5');
  expect(formatNumber(1234.5, fmt('fixed:1'), 'de-DE')).toBe('1.234,5');
  expect(formatNumber(1234.5, fmt('plain:1'), 'en-US')).toBe('1234.5');
  expect(formatNumber(1234.5, fmt('fixed:0'), 'en-US')).toBe('1,235');
  expect(formatNumber(0.084, fmt('percent:1'), 'en-US')).toBe('8.4%');
  expect(formatNumber(8.35, fmt('pct:1'), 'en-US')).toBe('8.4%');
  expect(formatNumber(1234567, fmt('compact'), 'en-US')).toBe('1.2M');
  expect(formatNumber(1.5e-7, fmt('compact'), 'en-US')).toBe('1.5E-7');
  // A cached formatter still shows a negative value that rounds to zero as zero.
  expect(formatNumber(-0.001, fmt('fixed:1'), 'en-US')).toBe('0.0');
  expect(formatNumber(-0.001, fmt('fixed:1'), 'en-US')).toBe('0.0');
  // The default locale (undefined) is its own key, not mixed with a named one.
  expect(formatNumber(1234.5, fmt('fixed:1'))).toBe(new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(1234.5));
});

it('parses with the cached locale formatter too', () => {
  expect(parseUserNumber('1.234,5', 'de-DE')).toBe(1234.5);
  expect(parseUserNumber('1,234.5', 'en-US')).toBe(1234.5);
  expect(parseUserNumber('1,5', 'en-US')).toBeUndefined();
});

it('still throws for an invalid locale, every time, without caching anything for it', () => {
  expect(() => formatNumber(1, fmt('fixed:0'), 'not a locale!')).toThrow(RangeError);
  expect(() => formatNumber(1, fmt('fixed:0'), 'not a locale!')).toThrow(RangeError);
});

it('keeps the default locale apart from an empty locale string, which still throws', () => {
  const f = fmt('auto');
  formatNumber(1234.5, f);
  parseUserNumber('1');
  expect(() => formatNumber(1234.5, f, '')).toThrow(RangeError);
  expect(() => parseUserNumber('1', '')).toThrow(RangeError);
});

it('evicts a formatter when the bounded cache fills, then reuses its replacement', () => {
  const made = vi.spyOn(Intl, 'NumberFormat');
  const sentinel = fmt('auto');
  const first = formatNumber(1234.5, sentinel, 'en-US');
  const afterFirst = made.mock.calls.length;
  expect(formatNumber(1234.5, sentinel, 'en-US')).toBe(first);
  expect(made.mock.calls.length).toBe(afterFirst);
  // 16 digit counts × 2 kinds × many locales: well past the bound; every result must still be right.
  const locales = ['en-US', 'de-DE', 'fr-FR', 'ru-RU', 'ja-JP', 'es-ES', 'it-IT', 'pt-BR', 'nl-NL', 'sv-SE'];
  for (const locale of locales) for (let d = 0; d <= 15; d++) for (const kind of ['fixed', 'plain']) {
    const spec = `${kind}:${d}`;
    expect(formatNumber(1.25, fmt(spec), locale)).toBe(new Intl.NumberFormat(locale, { minimumFractionDigits: d, maximumFractionDigits: d, ...(kind === 'plain' ? { useGrouping: false } : {}) }).format(1.25));
  }
  // The matrix never requests auto/en-US, so it cannot repopulate the sentinel after eviction.
  const afterFill = made.mock.calls.length;
  expect(formatNumber(1234.5, sentinel, 'en-US')).toBe(first);
  expect(made.mock.calls.length).toBe(afterFill + 1);
  expect(formatNumber(1234.5, sentinel, 'en-US')).toBe(first);
  expect(made.mock.calls.length).toBe(afterFill + 1);
});
