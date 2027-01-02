import katex from 'katex';
import { describe, expect, it } from 'vitest';
import { MAX_TEX_DEPTH, renderActive, renderKatex, renderTex, texDepth } from '../src/index.js';
import { TEX_MAY_BE_TOO_DEEP } from '../src/tex.js';

// Use spaces between braces in documents: `{{x}}` would be a Calc placeholder.
const nested = (open: string, close: string, n: number) => open.repeat(n) + 'x' + close.repeat(n);
const tooDeep = 'title="the formula is nested too deeply"';

describe('texDepth (#243)', () => {
  it.each([
    ['', 0], ['x + y', 0], ['{x}', 1], ['x^{y_{z}}', 2], ['\\frac{a}{b}', 1],
    ['\\{ x \\}', 0], ['\\left( x \\right)', 1], ['\\left\\{ \\frac{a}{b} \\right.', 2],
    ['a \\leftarrow b \\rightarrow c', 0], ['\\leftrightarrow', 0], ['\\leftx', 0],
    ['\\begin{matrix} a \\end{matrix}', 2], ['}}}{x}', 1], ['\\\\{x}', 1],
    ['x % { { {', 0], ['{ % }\n x }', 1], ['% {\n{x}', 1], ['\\verb|{{{| x', 0], ['\\verb*+{+ {x}', 1], ['\\verb', 0],
  ])('%s has depth %i', (tex, depth) => {
    expect(texDepth(tex)).toBe(depth);
  });

  it('skips comments and verbatim text both ways (#249 review)', () => {
    // Commented braces neither open groups nor close real ones.
    expect(texDepth('x % ' + '{ '.repeat(MAX_TEX_DEPTH + 1))).toBe(0);
    expect(texDepth('{ % }\n'.repeat(MAX_TEX_DEPTH + 1) + 'x' + ' }'.repeat(MAX_TEX_DEPTH + 1))).toBe(MAX_TEX_DEPTH + 1);
    expect(texDepth('\\verb|' + '{'.repeat(500) + '|')).toBe(0);
    // After \\url a % is a character, as in its argument.
    expect(texDepth('\\url{%}' + '\\sqrt{'.repeat(500))).toBe(500);
    // It may start a comment too, and then the group stays open.
    expect(texDepth('\\url{a}{ % }\n' + '{ % }\n'.repeat(500))).toBe(501);
    expect(texDepth('\\url{%}{{ % }} % }\n{{{}}}\n{}')).toBe(5);
    // A backslash before the end of the line changes nothing.
    expect(texDepth('\\url{a}{ % }\\\n' + '{ % }\\\n'.repeat(500))).toBe(501);
    expect(texDepth('\\url{a}' + '{\\verb\n}\\\n'.repeat(500))).toBe(500);
    // A \\verb between two line feeds may hide the line that closes the group.
    expect(texDepth('\\url{a}' + '{\\verb\n}\n'.repeat(500))).toBe(500);
    expect(texDepth('{\\verb\n}\n'.repeat(500))).toBe(500);
    // Groups that close on the line with the % don't add up.
    expect(texDepth('\\url{a%20b}' + '\\frac{1}{2}'.repeat(500))).toBe(1);
    expect(texDepth('\\url{a%20b}\n'.repeat(3) + '{x}')).toBe(4);
    expect(renderTex('x % ' + '{ '.repeat(MAX_TEX_DEPTH + 1), true)).not.toContain('katex-error');
  });

  it('is linear in the length of the formula', () => {
    const big = '{ '.repeat(200_000) + '}'.repeat(200_000);
    const start = performance.now();
    expect(texDepth(big)).toBe(200_000);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('the nesting limit (#243)', () => {
  it('typesets formulas up to the limit and refuses deeper ones without calling KaTeX', () => {
    for (const [open, close] of [['{ ', ' }'], ['\\frac{', '}{y}'], ['x^{', '}'], ['\\left(', '\\right)']] as const) {
      expect(renderTex(nested(open, close, MAX_TEX_DEPTH), true)).not.toContain('katex-error');
      expect(renderTex(nested(open, close, MAX_TEX_DEPTH + 1), true)).toContain(tooDeep);
      expect(renderTex(nested(open, close, 5000), false)).toContain(tooDeep);
    }
    let called = false;
    const spy = { renderToString: () => { called = true; return ''; } };
    expect(renderKatex(spy, nested('{ ', ' }', MAX_TEX_DEPTH + 1), true)).toContain(tooDeep);
    expect(called).toBe(false);
  });

  it('still catches what KaTeX throws within the limit, and escapes the source', () => {
    const throwing = { renderToString: () => { throw new Error('boom'); } };
    expect(renderKatex(throwing, '<b>&', true)).toBe('<span class="katex-error" title="the formula could not be rendered" style="color:#cc0000">&#60;b&#62;&#38;</span>');
    expect(renderKatex(katex, 'x^2', false)).toContain('<math');
  });

  it('reports one positioned error per visible formula and renders the rest of the document', () => {
    const source = `# Title\n\n$$ ${nested('{ ', ' }', 5000)} $$\n\nAfter $${nested('{ ', ' }', 200)}$.\n`;
    const { html, messages } = renderActive(source, { locale: 'en-US' });
    expect(html).toContain('<h1');
    expect(html).toContain('After');
    const deep = messages.filter(m => m.message.includes('levels deep'));
    expect(deep.map(m => [m.severity, m.line])).toEqual([['error', 3], ['error', 5]]);
    expect(deep[0]!.message).toBe(`formula nests groups more than ${MAX_TEX_DEPTH} levels deep, so it is shown as source`);
  });

  it('warns when a value could push a formula past the limit (#249 review)', () => {
    // 98 braces + the placeholder: {3}^2 adds 1 level (99); -3 before ^ adds 3 (101).
    const source = (x: number) => '```calc\ninput x = ' + x + ' in -10..10\n```\n\n$$ ' + '{ '.repeat(98) + '{{x}}^2' + ' }'.repeat(98) + ' $$\n';
    const positive = renderActive(source(3));
    expect(positive.html).not.toContain('katex-error');
    expect(positive.messages.map(m => [m.severity, m.message])).toEqual([['warning', TEX_MAY_BE_TOO_DEEP]]);
    const negative = renderActive(source(-3));
    expect(negative.html).toContain(tooDeep);
    expect(negative.messages.map(m => m.severity)).toEqual(['error']);
    // Far from the limit, values never warn.
    expect(renderActive(source(3).replace('{ '.repeat(98), '{ ').replace(' }'.repeat(98), ' }')).messages).toEqual([]);
  });

  it('refuses macro-built nesting before KaTeX sees it (#250)', () => {
    // The source nests 2 levels; KaTeX would expand \a until maxExpand.
    const html = renderTex('\\def\\a{\\frac{\\a}{y}}\\a', true);
    expect(html).toContain('title="macro definitions aren&#39;t supported in ActiveMD math"');
  });

  it('does not report formulas within the limit or inside hidden conditions', () => {
    expect(renderActive(`$$ ${nested('{ ', ' }', MAX_TEX_DEPTH)} $$`).messages).toEqual([]);
    const hidden = '```calc\ninput x = 0 in 0..1\n```\n\n:::when[x > 0]\n$$ ' + nested('{ ', ' }', 500) + ' $$\n:::\n';
    expect(renderActive(hidden).messages.filter(m => m.message.includes('levels deep'))).toEqual([]);
  });
});
