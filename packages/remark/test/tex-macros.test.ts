import katex from 'katex';
import { describe, expect, it } from 'vitest';
import { renderActive, renderKatex, renderTex, TEX_MACRO_COMMANDS, texMacro } from '../src/index.js';

const refused = 'title="macro definitions aren&#39;t supported in ActiveMD math"';
const message = (name: string) => `formula defines a macro with \\${name}; macro definitions aren't supported in ActiveMD math, so it is shown as source`;

describe('texMacro (#250)', () => {
  it.each([
    ['\\def\\a{x}\\a', 'def'], ['\\gdef\\a{x}', 'gdef'], ['\\edef\\a{x}', 'edef'], ['\\xdef\\a{x}', 'xdef'],
    ['\\let\\a=\\frac', 'let'], ['\\futurelet\\a\\b\\c', 'futurelet'], ['\\global\\def\\a{x}', 'global'],
    ['\\newcommand{\\a}{x}', 'newcommand'], ['\\renewcommand{\\frac}{x}', 'renewcommand'], ['\\providecommand\\a{x}', 'providecommand'],
    ['x + \\def', 'def'], ['\\long\\def\\a{x}', 'def'], ['\\def1', 'def'], ['{\\let}', 'let'], ['\\newcommand', 'newcommand'],
    ['\\verb|x| \\def\\a{y}', 'def'], ['% \\def\n\\let\\a=b', 'let'],
  ])('finds the macro command in %s', (tex, name) => {
    expect(texMacro(tex)).toBe(name);
  });

  it.each([
    'x + y', '\\frac{a}{b}', '\\definecolor{c}{RGB}{1,2,3}', '\\letter', '\\letA', '\\defined', '\\globally', '\\newcommands',
    '\\Def', '\\LET', '\\\\def', '\\\\let x', '\\text{def let global}', 'x % \\def\\a{y}',
    '\\verb|\\def\\a{y}|', '\\verb*+\\newcommand+', '\\verb@\\def@', '\\{ \\def',
  ])('matches only whole command names, outside comments and \\verb: %s', tex => {
    // '\\{ \\def' is an escaped brace, then \def: it is a macro command.
    expect(texMacro(tex)).toBe(tex === '\\{ \\def' ? 'def' : undefined);
  });

  it('also finds KaTeX internal commands, whose names have @ (#404 review)', () => {
    // \\tag expands to \\gdef\\df@tag{…}; with \\df@tag as its own argument it refers to itself.
    for (const [tex, name] of [['\\tag{\\df@tag}x', 'df@tag'], ['x\\tag*{\\df@tag}', 'df@tag'], ['\\def@x', 'def@x'], ['\\@def', '@def']] as [string, string][]) expect(texMacro(tex)).toBe(name);
    expect(texMacro('\\tag{1} x')).toBeUndefined();
    expect(texMacro('\\verb@\\df@tag@')).toBeUndefined();
    const { html, messages } = renderActive('$$\\tag{\\df@tag}x$$', { locale: 'en-US' });
    expect(messages.map(m => m.message)).toEqual(["formula uses KaTeX's internal command \\df@tag; internal commands (with @) aren't supported in ActiveMD math, so it is shown as source"]);
    expect(html).toContain(refused);
  });

  it('covers exactly the commands named in the decision', () => {
    expect(TEX_MACRO_COMMANDS).toEqual(['def', 'gdef', 'edef', 'xdef', 'let', 'futurelet', 'global', 'newcommand', 'renewcommand', 'providecommand']);
  });

  it('is linear in the length of the formula', () => {
    const big = '\\x '.repeat(200_000) + '\\def';
    const start = performance.now();
    expect(texMacro(big)).toBe('def');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('refusing macro definitions in math (#250)', () => {
  it('refuses every macro command without calling KaTeX, and escapes the source', () => {
    for (const name of TEX_MACRO_COMMANDS) {
      let called = false;
      const spy = { renderToString: () => { called = true; return ''; } };
      expect(renderKatex(spy, `\\${name}<b>`, true)).toBe(`<span class="katex-error" ${refused} style="color:#cc0000">\\${name}&#60;b&#62;</span>`);
      expect(called).toBe(false);
    }
  });

  it('still typesets commands that only start like one', () => {
    for (const tex of ['\\left( x \\right)', '\\leftarrow', '\\leftrightarrow', '\\text{def}']) expect(renderTex(tex, false)).not.toContain('katex-error');
    expect(renderKatex(katex, '\\left( x \\right)', false)).not.toContain('katex-error');
  });

  it('reports one positioned error per visible formula and renders the rest', () => {
    const source = '# Title\n\nInline $\\gdef\\x{1} \\x$ here.\n\n$$\n\\newcommand{\\half}{\\frac12}\n\\half\n$$\n\n$$ \\frac{1}{2} $$\n';
    const { html, messages } = renderActive(source, { locale: 'en-US' });
    expect(messages.map(m => [m.severity, m.message, m.line])).toEqual([
      ['error', message('gdef'), 3],
      ['error', message('newcommand'), 5],
    ]);
    expect(html.split(refused)).toHaveLength(3);
    expect(html).toContain('<h1');
    expect(html).toContain('<math');
  });

  it('reports a macro instead of the nesting limit for a formula with both', () => {
    const deep = '{ '.repeat(101) + 'x' + ' }'.repeat(101);
    const { html, messages } = renderActive(`$$ \\def\\a{x} ${deep} $$`);
    expect(messages.map(m => m.message)).toEqual([message('def')]);
    expect(html).toContain(refused);
  });

  it('checks the formula with its values, and not inside hidden conditions', () => {
    const calc = '```calc\ninput x = 0 in 0..1\n```\n\n';
    expect(renderActive(`${calc}$$ {{x}} \\let\\a=b $$`).messages.map(m => m.message)).toEqual([message('let')]);
    expect(renderActive(`${calc}:::when[x > 0]\n$$ \\def\\a{x} $$\n:::\n`).messages).toEqual([]);
  });
});
