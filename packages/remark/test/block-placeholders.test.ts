// Calc blocks inside {{…}} placeholders (#217, #234): one scanner for math and labels.
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { placeholders, renderActive, scanPlaceholders, substitute } from '../src/index.js';

const doc = (html: string) => new JSDOM(html).window.document;
const sources = (text: string, escapes = false) => scanPlaceholders(text, { escapes }).matches.map(m => m.source);

describe('scanPlaceholders', () => {
  it.each([
    ['{{x}}', ['x']],
    ['a {{x}} b {{ y | fixed:2 }}', ['x', ' y | fixed:2 ']],
    // D1, option A: the placeholder opens at the last two braces of a run.
    ['x^{{{n}}+1}', ['n']],
    ['{{{ y }}}', [' y ']],
    ['{{{{base}}}}', ['base']],
    // A block needs a space after {{; inside it, braces nest.
    ['{{ { y = 2; y } }}', [' { y = 2; y } ']],
    ['{{ { a = { b = 1; b }; a } }}', [' { a = { b = 1; b }; a } ']],
    ['{{ {y}}}', [' {y}']],
    ['{{ { y = 2; y } | fixed:1 }} and {{z}}', [' { y = 2; y } | fixed:1 ', 'z']],
    // A stray } at depth zero is TeX grouping in math, as before.
    ['{{x}^2}}', []],
    ['\\frac{{a}}{b}', ['a']],
    ['no placeholders {x}', []],
  ])('finds the placeholders in %s', (text, expected) => {
    expect(sources(text)).toEqual(expected);
    expect(scanPlaceholders(text).unclosed).toBeUndefined();
  });

  it('keeps every character in order across text and placeholders', () => {
    const text = 'a {{{ {y = 1; y} }}} b {{c}}';
    const scan = scanPlaceholders(text);
    expect(scan.parts.map(p => typeof p === 'string' ? p : text.slice(p.start, p.end)).join('')).toBe(text);
    expect(scan.matches.map(m => text.slice(m.start, m.end))).toEqual(['{{ {y = 1; y} }}', '{{c}}']);
  });

  it.each([
    ['{{x', 0],
    ['a {{ { y = 2; y }', 2],
    ['{{{ y', 1],
  ])('reports an unclosed placeholder in %s at its opening braces', (text, offset) => {
    expect(scanPlaceholders(text).unclosed).toBe(offset);
  });

  it('treats \\{{ as a literal {{ only with escapes, and a label stray } as unclosed', () => {
    expect(scanPlaceholders('\\{{x}} {{y}}', { escapes: true }).parts).toEqual(['{{x}} ', expect.objectContaining({ source: 'y' })]);
    expect(sources('\\{{x}}')).toEqual(['x']);
    expect(scanPlaceholders('{{x}^2}}', { escapes: true }).unclosed).toBe(0);
  });

  it('stays linear when TeX groups fall back after many candidate placeholders', () => {
    // Every `{{` here is TeX grouping closed by a single `}`; each candidate must not rescan the rest.
    const text = '{{a'.repeat(40_000) + '}x'.repeat(80_000);
    const started = performance.now();
    expect(scanPlaceholders(text).matches).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(sources('{{x {{a}} y}')).toEqual(['a']);
  });

  it('gives the browser runtime the same expressions, formats removed', () => {
    expect(placeholders('x^{{{n}}+1} + {{ { y = 2; y } | fixed:1 }}')).toEqual(['n', '{ y = 2; y }']);
  });

  it('substitutes block placeholders as one TeX group each', () => {
    expect(substitute('x^{{{n}}+1} = {{ { y = 2; y } }}', [{ kind: 'value', value: 3 }, { kind: 'value', value: 2 }])).toBe('x^{{3}+1} = {2}');
  });
});

describe('blocks in math', () => {
  const calc = '```calc\ninput x = 3\nn = 2\n```\n\n';
  const tex = (md: string) => doc(renderActive(calc + md, { locale: 'en-US' }).html).querySelector('.active-math')?.textContent ?? '';

  it.each([
    ['$$ {{ { q = 2; q } }} $$', '{2}'],
    ['$$ {{ { y = x * 2; y } }} $$', '{6}'],
    ['$$ {{ { a = { b = x; b + 1 }; a * 10 } | fixed:1 }} $$', '{40.0}'],
    ['$$ x^{{{n}}+1} $$', 'x^{{2}+1}'],
    ['$$ {{{ n }}} $$', '{{2}}'],
    ['$ {{ {k = 5; k} }} + {{x}} $', '{5} + {3}'],
  ])('renders %s', (md, expected) => {
    const result = renderActive(calc + md, { locale: 'en-US' });
    expect(result.messages).toEqual([]);
    expect(tex(md)).toContain(expected);
  });

  it('keeps the block source in data-active-tex for the browser to recompute', () => {
    const el = doc(renderActive(calc + '$$ {{ { y = x * 2; y } }} $$').html).querySelector('.active-math');
    expect(el?.getAttribute('data-active-tex')).toBe('{{ { y = x * 2; y } }}');
  });

  it.each([
    ['$$ {{ { t = 2 } }} $$', 'a block must end with an expression'],
    ['$$ {{ { t = 2; u } }} $$', 'unknown name "u"'],
    ['$$ {{ {} }} $$', 'an empty record has no fields'],
    ['$$ {{ { t = 2; t } $$', 'unclosed {{ in math'],
  ])('reports %s at the formula', (md, message) => {
    const result = renderActive(calc + md);
    expect(result.messages).toEqual([expect.objectContaining({ message: expect.stringContaining(message), line: 6, column: 1, severity: 'error' })]);
  });
});

describe('blocks in flow labels', () => {
  it('renders a block placeholder in a node label and still honours \\{{', () => {
    const md = '```calc\ninput x = 4\n```\n\n:::flow[T]\n::node[Half {{ { h = x / 2; h } }} \\{{lit}}]{id=a}\n:::\n';
    const result = renderActive(md, { locale: 'en-US' });
    expect(result.messages).toEqual([]);
    expect(doc(result.html).querySelector('.active-flow-node')!.textContent).toBe('Half 2 {{lit}}');
  });

  it('reports an error inside a block placeholder at the node', () => {
    const md = '```calc\ninput x = 4\n```\n\n:::flow[T]\n::node[Half {{ { h = x / 2 } }}]{id=a}\n:::\n';
    expect(renderActive(md).messages).toEqual([expect.objectContaining({ message: expect.stringContaining('a block must end with an expression'), line: 6 })]);
  });
});

// Review of #239: inner braces count only for a block shape, so double-braced TeX groups stay TeX.
describe('TeX groups inside double braces stay TeX', () => {
  it.each([
    ['\\sqrt{{a^{2}}}'],
    ['\\frac{{x_{1}}}{2}'],
    ['x^{{n_{k}}}'],
    ['\\overline{{z_{1}}}'],
    ['{{\\mathbf{v}}}'],
    ['{{ \\text{a} }}'],
    ['\\frac{{ a^{2} + b }}{c}'],
  ])('%s has no placeholder', (tex) => {
    expect(scanPlaceholders(tex).matches).toEqual([]);
    const result = renderActive('```calc\nn = 2\n```\n\n$$ ' + tex + ' $$');
    expect(result.messages).toEqual([]);
    expect(doc(result.html).querySelector('.active-math')?.textContent).toContain(tex);
  });

  it.each([
    ['{{ { y = 2; y } }}', [' { y = 2; y } ']],
    ['{{ x * { y = 2; y } }}', [' x * { y = 2; y } ']],
    ['{{ {{{{{10}}}}} }}', [' {{{{{10}}}}} ']],
    ['{{\n  { y = 2\n    y }\n}}', ['\n  { y = 2\n    y }\n']],
    // Brace-free text is a placeholder under every rule, as before blocks.
    ['\\sqrt{{n}}', ['n']],
    // A result-only block that is not first has no block shape; it means the same as 2 * n.
    ['{{ 2 * {n} }}', []],
    // Cyrillic record fields match lexer.ts: letters count as recordOpen, non-letters U+0482–U+0489 do not (#748).
    ['{{ {а: 1} }}', [' {а: 1} ']],
    ['{{ 2 * {а: 1} }}', [' 2 * {а: 1} ']],
    ['{{ 2 * {\u0482: 1} }}', []],
    ['{{ 2 * {а\u0483: 1} }}', []],
  ])('reads %s by its shape', (tex, expected) => {
    expect(sources(tex)).toEqual(expected);
  });

  it('reports inner braces that are not a block in a label as malformed', () => {
    const scan = scanPlaceholders('A {{ 2 * {n} }}', { escapes: true });
    expect(scan.malformed).toBe(2);
    const result = renderActive('```calc\nn = 2\ninput t = 0\n```\n\n::edit[A {{ 2 * {n} }}]{input=t}');
    expect(result.messages).toEqual([expect.objectContaining({ message: expect.stringContaining('inner braces must form a Calc block') })]);
  });

  it.each([
    ['$$ {{{ y = 2; y }}} $$'],
    ['$$ x^{{{a = 1; a}}} $$'],
  ])('suggests a space when a block follows {{ directly: %s', (md) => {
    const result = renderActive('```calc\nn = 2\n```\n\n' + md);
    expect(result.messages).toEqual([expect.objectContaining({ message: expect.stringContaining('put a space after {{: {{ { … } }}') })]);
  });

  it('gives no space hint when the placeholder is not after a brace', () => {
    const result = renderActive('```calc\nn = 2\n```\n\n$$ {{ y = 2; y }} $$');
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]!.message).not.toContain('put a space');
  });
});
