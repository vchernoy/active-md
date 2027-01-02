import { describe, expect, it } from 'vitest';
import { braceIndex } from '../src/brace-index.js';
import { blockSpaceHint, scanPlaceholders } from '../src/placeholder-scan.js';

describe('the braces of a text', () => {
  it('pairs each { with its }', () => {
    const text = '}{a{b}}{';
    const { closing } = braceIndex(text);
    expect([...text].map((_, i) => closing(i))).toEqual([-1, 6, -1, 5, -1, -1, -1, -1]);
  });

  it.each([
    ['x + 1', true], ['', true],
    // A block or a record comes first, after any white space.
    ['{ y }', true], [' \n\t{a}', true],
    ['x * { y = 2; y }', true], ['2 * {n}', false], ['a^{2}', false],
    // A record literal anywhere: a name and a colon, but no number and no other word between them.
    ['2 * ({ a: 10 }.a)', true], ['2 * {\n  _b1 : 1}', true], ['2 * {цена: 1}', true], ['2 * {1: 2}', false], ['2 * {a b: 2}', false],
  ])('takes %j for Calc by its shape: %s', (source, expected) => {
    // What is around the part must not count.
    const text = `{ a: 1; ${source}}; { b: 2 }`;
    const from = '{ a: 1; '.length;
    expect(braceIndex(text).calcShaped(from)).toBe(expected);
  });

  it('skips closed Calc strings if asked to (#873)', () => {
    const closing = (text: string, strings: boolean) => braceIndex(text, { strings }).closing(0);
    expect([closing('{"}"}', true), closing('{"}"}', false)]).toEqual([4, 2]);
    expect(closing(String.raw`{"\"}"}`, true)).toBe(6);
    // A string ends on its line, and one that doesn't end is no string.
    expect([closing('{"}\n"}', true), closing('{"}', true)]).toEqual([2, 2]);
    expect(braceIndex('{a^{2} "; { b:"}', { strings: true }).calcShaped(1)).toBe(false);
  });

  it.each([
    ['n + 1', false], ['"a" + 1', true], ['"a" == s', false], ['"a" in s', false], ['f("a")', false], ['["a"]', false], ['{ a: "a" }', false],
    ['f"(x) = g"(x)', true], ['12 "(x) = 1"', true], ['(a)"b" = x', true], ['[a]"b"', true], ['x = {1}"b"', true], ['x = y\'"b"', true], ['x = 12 "b"', true], ['x = 12\t"b"', true],
    ['x = athen "b"', true], ['not "a" == s', false], ['[for y in xs do "a"] == xs', false], ['in"(x) = g"(x)', true], ["y' \"(x) = 1\"", true], ['b == 1 and "a" == s', false], ['(1) < 2 or "a" == s', false],
    ['if "a" == s then "b" == s else "c" in s', false], ['\\sin x', true], ['"\\n" == s', false], ['a; b', true], ['{ a; b }', false],
  ])('knows that %j can or can\'t be a number: %s', (source, expected) => {
    expect(braceIndex(`{${source}}`, { strings: true }).neverNumber(1)).toBe(expected);
  });
});

describe('the parts of a text with placeholders', () => {
  const parts = (text: string, escapes = false) => scanPlaceholders(text, { escapes }).parts.map(part => (typeof part === 'string' ? part : [part.source]));

  it('has no empty parts, and one part for the text between two placeholders', () => {
    expect(scanPlaceholders('')).toEqual({ parts: [], matches: [] });
    expect(parts('{{a}}{{b}}')).toEqual([['a'], ['b']]);
    expect(parts('{{a}} {{x}^2}} \\sqrt{{x_{1}}} {{{b}}}')).toEqual([['a'], ' {{x}^2}} \\sqrt{{x_{1}}} {', ['b'], '}']);
    expect(parts('a \\{{x}} \\{{y}} {{z}}', true)).toEqual(['a {{x}} {{y}} ', ['z']]);
  });

  it('gives a placeholder its place and its source as written', () => {
    const scan = scanPlaceholders(String.raw`\$ {{ "\$" }}`, { escapes: true });
    expect(scan).toEqual({ parts: ['$ ', { start: 3, end: 13, source: String.raw` "\$" ` }], matches: [{ start: 3, end: 13, source: String.raw` "\$" ` }] });
  });

  it.each([
    [String.raw`\{{x}}`, ['{{x}}']],
    [String.raw`\\{{x}}`, ['\\', ['x']]],
    [String.raw`\\\{{x}}`, ['\\{{x}}']],
    [String.raw`\\\\{{x}}`, ['\\\\', ['x']]],
    // The backslash is what counts, not where the text before it ended.
    [String.raw`{{a}}\{{x}}\\{{b}}`, [['a'], '{{x}}\\', ['b']]],
    [String.raw`\{{\{{\\{{a}}`, ['{{{{\\', ['a']]],
  ])('reads the backslashes before {{ of a label in pairs: %s', (text, expected) => {
    expect(parts(text, true)).toEqual(expected);
  });

  it('keeps what it found before a problem, and the rest as text', () => {
    expect(scanPlaceholders('{{a}} {{b', { escapes: true })).toEqual({ parts: [{ start: 0, end: 5, source: 'a' }, ' {{b'], matches: [{ start: 0, end: 5, source: 'a' }], unclosed: 6 });
    expect(scanPlaceholders('{{a}} {{b {c} }} {{d}}', { escapes: true })).toEqual({
      parts: [{ start: 0, end: 5, source: 'a' }, ' {{b {c} }} {{d}}'], matches: [{ start: 0, end: 5, source: 'a' }], malformed: 6,
    });
  });

  it('tells math from labels where braces are no placeholder', () => {
    // Math: grouping, so the placeholders after it count.
    for (const text of ['{{x}^2} {{a}}', '{{{x} {{a}}', '{{x_{1}}} {{a}}']) expect(parts(text).at(-1)).toEqual(['a']);
    expect(scanPlaceholders('{{{x} {{a}}', { escapes: true })).toMatchObject({ matches: [], unclosed: 1 });
    // Braces that never close are a problem in both, at the last two of the run.
    for (const escapes of [false, true]) expect(scanPlaceholders('{{{x {{a}}', { escapes })).toMatchObject({ matches: [], unclosed: 1 });
  });

  it.each([['{{', 50_000], ['{{ x ', 20_000], ['{{x}^2}} ', 11_000], ['\\{{', 33_000], ['{{ 2*{n} }} ', 8_000], ['{ ', 50_000], ['\\', 100_000]])('takes linear time for %j many times', (piece, times) => {
    const text = piece.repeat(times);
    const started = performance.now();
    scanPlaceholders(text);
    scanPlaceholders(text, { escapes: true });
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

it('hints at the space only for a block right after a brace', () => {
  const hint = (text: string) => blockSpaceHint(text, scanPlaceholders(text).matches[0]!);
  expect(hint('{{{ y = 2; y }}}')).toBe(' (for a block right inside {{…}}, put a space after {{: {{ { … } }})');
  expect(hint('{{{ y }}}')).toBe('');
  expect(hint('{{ y = 2; y }}')).toBe('');
  expect(hint('a {{ { y = 2; y } }}')).toBe('');
});
