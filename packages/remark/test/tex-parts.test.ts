import { formatNumber, type Format } from '@vchernoy/calc';
import { describe, expect, it, vi } from 'vitest';
import { placeholders, substitute } from '../src/formula-values.js';
import { katexSettings, renderKatex } from '../src/katex-render.js';
import { scanPlaceholders } from '../src/placeholder-scan.js';
import { texLogging, texLoggingMessage, texMacro, texMacroMessage } from '../src/tex-commands.js';
import { DEEPEST_TEX_VALUE, MAX_TEX_DEPTH, texDepth } from '../src/tex-depth.js';
import { formattedTexNumber, formattedTextToTex, texNumber } from '../src/tex-number.js';
import { needsParentheses } from '../src/tex-parentheses.js';
import { lettersEnd, texReader } from '../src/tex-source.js';
import { textModeReader } from '../src/tex-text-mode.js';
import * as entry from '../src/tex.js';

describe('the pieces of a formula', () => {
  /** Each piece as its kind and its source. */
  function pieces(tex: string) {
    const found: [string, string][] = [], read = texReader(tex);
    for (let at = 0; at < tex.length;) {
      const { kind, end } = read(at);
      found.push([kind, tex.slice(at, end)]);
      at = end;
    }
    return found;
  }

  it('are characters and commands', () => {
    expect(pieces('x\\frac1{\\{é')).toEqual([['character', 'x'], ['command', '\\frac'], ['character', '1'], ['character', '{'], ['command', '\\{'], ['character', 'é']]);
    expect(texReader('\\frac1')(0).text).toBe('frac');
    expect(texReader('\\{')(0).text).toBe('{');
    expect(texReader('a\\\\b')(1)).toEqual({ kind: 'command', text: '\\', end: 3 });
    // A backslash that ends the formula is a command without a name.
    expect(texReader('x\\')(1)).toEqual({ kind: 'command', text: '', end: 2 });
  });

  it.each([
    ['% \\verb|{\nx', 'comment', '% \\verb|{'], ['% a', 'comment', '% a'], ['%', 'comment', '%'],
    ['\\verb|{%|x', 'verbatim', '\\verb|{%|'], ['\\verb*+a+b', 'verbatim', '\\verb*+a+'], ['\\verb a b', 'verbatim', '\\verb a '],
    ['\\verb||x', 'verbatim', '\\verb||'], ['\\verb*aba', 'verbatim', '\\verb*aba'], ['\\verb**x*', 'verbatim', '\\verb**x*'], ['\\verb\r%\rx', 'verbatim', '\\verb\r%\r'], ['\\verb\n%\nx', 'verbatim', '\\verb\n%\n'], ['\\verb*\n|\nx', 'verbatim', '\\verb*\n|\n'],
    // A \\verb that nothing ends on its line is a command, and what follows is read as usual.
    ...['\\verb|x\ny|', '\\verb|x\ry|', '\\verb|x\u2028y|', '\\verb|x\u2029y|', '\\verb', '\\verb*', '\\verb|', '\\verb*|x', '\\verb\nx', '\\verb*\nx'].map(tex => [tex, 'command', '\\verb']),
    // KaTeX reads the accent together with the %.
    ['%\u0301x', 'character', '%'], ['%\u036fx', 'character', '%'], ['%\u02ffx', 'comment', '%\u02ffx'], ['%\u0370x', 'comment', '%\u0370x'],
    ['\\verbatim|x|', 'command', '\\verbatim'], ['\\%x', 'command', '\\%'],
  ])('start %j with a %s', (tex, kind, source) => {
    expect(pieces(tex)[0]).toEqual([kind, source]);
  });

  it('with many \\verb on one line or several are found as if each was alone', () => {
    const found = pieces('\\verb|a|\\verb|b\\verb+c|+\\verb+|\n\\verb|d|\\verb+').filter(([kind]) => kind !== 'character');
    expect(found).toEqual([['verbatim', '\\verb|a|'], ['verbatim', '\\verb|b\\verb+c|'], ['command', '\\verb'], ['verbatim', '\\verb|d|'], ['command', '\\verb']]);
  });

  it('take linear time when many \\verb have no end', () => {
    for (const between of ['', '\n']) {
      const tex = Array.from({ length: 2000 }, (_, i) => `\\verb${String.fromCharCode(0x1000 + i)}${between}`).join('');
      const search = vi.spyOn(String.prototype, 'indexOf');
      try {
        expect(pieces(tex).filter(([kind]) => kind === 'command')).toHaveLength(2000);
        // Each search would read the rest of the formula.
        expect(search.mock.contexts.filter(text => String(text) === tex)).toEqual([]);
      } finally { search.mockRestore(); }
    }
  });

  it('are no comments after a command in which KaTeX reads % as a character', () => {
    const comments = (tex: string) => pieces(tex).filter(([kind]) => kind === 'comment').map(([, source]) => source);
    for (const name of ['url', 'href', 'includegraphics', 'htmlClass', 'htmlId', 'htmlStyle', 'htmlData']) expect(comments(`% a\n\\${name}{%}\n% b`), name).toEqual(['% a']);
    // The line feed may end a comment, so it is no delimiter of a \\verb there.
    expect(pieces('\\url{} % \\verb\n%|\n').filter(([kind]) => kind !== 'character')).toEqual([['command', '\\url'], ['command', '\\verb']]);
    // These aren't that command.
    expect(comments('\\urls % a')).toEqual(['% a']);
    expect(comments('\\\\url % a')).toEqual(['% a']);
    expect(comments('\\verb|\\url| % \\url\n% b')).toEqual(['% \\url', '% b']);
  });

  it('have names of ASCII letters', () => {
    expect([lettersEnd('aZ1', 0), lettersEnd('aZ1', 2), lettersEnd('aé', 0), lettersEnd('ab', 2)]).toEqual([2, 2, 1, 2]);
  });
});

describe('text mode', () => {
  /** For each placeholder, whether it is set as text. */
  const modes = (tex: string) => scanPlaceholders(tex).matches.map(textModeReader(tex));

  it.each([
    ['{{x}} \\text{a {{x}} {b {{x}}} {{x}}} {{x}}', [false, true, true, true, false]],
    // The placeholder is the argument itself; the one after it is not.
    ['\\text{{x}} {{x}}', [true, false]], ['\\mbox {{x}}{{x}}', [true, false]],
    // So is a single character.
    ['\\text a{{x}}', [false]],
    // The color and the length before the text of a box need no parentheses either.
    ['\\colorbox{red}{{{x}}} {{x}}', [true, false]], ['\\fcolorbox{a}{{{x}}}{{x}}{{x}}', [true, true, false]], ['\\raisebox{1pt}{a} {{x}}', [false]],
    ['\\colorbox{\\text{a}}{{x}}', [true]],
    // Another command takes the place of the one that waits for its argument.
    ['\\text\\frac{{x}}', [false]], ['\\textcolor{red}{{x}}', [false]],
    ['{{x}} % {{x}}\n{{x}}', [false, true, false]], ['% {{x}} {{x}}', [true, true]], ['% {{x}} \\text{\n{{x}}', [true, false]], ['\\text % a\n {{x}}', [true]],
    // After \\href a % is a character.
    ['\\href{a%20b}{y} {{x}}', [false]], ['\\url{%} \\text{{x}} % {{x}}', [true, false]],
    // The next line can't be told from a comment's: KaTeX chooses there.
    ['\\url{a} % \\text{\n{{x}}', [false]], ['\\url{a} % \\text{\\\n{{x}}', [false]], ['\\url{a%20b}\n\\text{{{x}}} \\verb|{{x}}|', [false, true]], ['\\url{a}\n\\text{{{x}}}', [true]], ['\\url{a}\\verb\n\\text{\n{{x}}', [false]],
    ['\\verb|{{x}}|{{x}}', [true, false]], ['\\verb|{{x}} {{x}}', [false, false]], ['\\text\\verb|a|{{x}}', [false]],
    // Braces that close nothing, and a placeholder whose first brace is escaped.
    ['}} \\text{a}} {{x}}', [false]], ['\\text{ \\{{x}} } {{x}}', [true, false]],
  ])('reads %s', (tex, expected) => {
    expect(modes(tex)).toEqual(expected);
  });

  it('takes linear time', () => {
    const tex = '\\text{a {{x}} '.repeat(15_000) + '}'.repeat(15_000);
    const started = performance.now();
    expect(modes(tex)).toEqual(Array(15_000).fill(true));
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('parentheses', () => {
  /** Asks for the number in the place of `#`. */
  const needs = (tex: string, value: number, number = String(value)) => needsParentheses(tex, { start: tex.indexOf('#'), end: tex.indexOf('#') + 1 }, value, number);

  it('are never needed for a plain number', () => {
    for (const tex of ['#^2', 'a - #', 'a \\cdot #^2']) expect(needs(tex, 2.5)).toBe(false);
  });

  it('are needed for a compound number before ^ and after a binary operator', () => {
    for (const tex of ['#^2', '# \n ^2', 'a+#', 'a \\times  #', '2\\div#', 'x}*#', '\\alpha/ #', ')-#']) expect(needs(tex, -3)).toBe(true);
    for (const tex of ['#', '#_2', '# 2^2', 'a #', '= #', '\\cdots #', '\\frac#', 'a \\pm #']) expect(needs(tex, -3)).toBe(false);
  });

  it('are not needed after a sign that is unary', () => {
    for (const before of ['', ' ', '=', '(', '[', '{', ',', ':', '^', '_', '+', '- ', '*', '/', '\\cdot ', '\\times', '\\div']) expect(needs(`${before}-#`, -3)).toBe(false);
  });

  it('are not needed after an operator for a positive number with separators', () => {
    for (const number of ['2{,}000', '2\\,000{,}50', '2.000{,}50']) {
      expect(needs('a - #', 2000, number)).toBe(false);
      expect(needs('#^2', 2000, number)).toBe(true);
    }
    expect(needs('a - #', -2000, '-2{,}000')).toBe(true);
    // A negative number that rounds to 0 still counts as negative.
    for (const number of ['0', '0{,}00']) expect(needs('a - #', -1e-7, number)).toBe(true);
    for (const number of ['1\\times 10^{24}', '50\\%', '1.2\\text{M}']) expect(needs('a - #', 5, number)).toBe(true);
  });
});

describe('numbers as TeX', () => {
  it('writes a plain number with at most 6 decimals, or as a power of ten', () => {
    expect([0, -0, 12, -3.5, 1 / 3, 1e-7, 2000000].map(texNumber)).toEqual(['0', '0', '12', '-3.5', '0.333333', '0', '2000000']);
    expect([1e21, -1.5e300].map(texNumber)).toEqual(['1\\times 10^{21}', '-1.5\\times 10^{300}']);
  });

  it('escapes what TeX would run, and braces the sign of an exponent', () => {
    expect(formattedTextToTex('')).toBe('');
    expect(formattedTextToTex('-1,234.5 %')).toBe('-1{,}234.5\\,\\%');
    expect(formattedTextToTex('\\a{b}$&#_^~')).toBe('\\backslash{}\\text{a}\\{\\text{b}\\}\\$\\&\\#\\_\\text{\\textasciicircum}\\text{\\textasciitilde}');
    expect(formattedTextToTex('1E-7')).toBe('1\\text{E}{-}7');
    expect(formattedTextToTex('a b-')).toBe('\\text{a}\\,\\text{b}{-}');
  });

  it('raises the exponent of a localized scientific number in math only', () => {
    const compact: Format = { kind: 'compact', digits: 2 };
    expect(formattedTexNumber(1234567, compact, 'en-US')).toBe('1.2\\text{M}');
    const text = formatNumber(3e20, compact, 'fa-IR');
    expect(text).toBe('۳×۱۰^۲۰');
    expect(formattedTexNumber(3e20, compact, 'fa-IR')).toBe(`\\TextOrMath{${formattedTextToTex(text)}}{\\text{۳}\\times \\text{۱۰}^{\\text{۲۰}}}`);
  });
});

describe('a formula with its values', () => {
  const value = (n: number) => ({ kind: 'value' as const, value: n });

  it('takes the results in the order of the expressions', () => {
    const tex = '{{a}} + {{ b | fixed:1 }} + {{x_{1}}} = {{ { y = 2; y } }}';
    expect(placeholders(tex)).toEqual(['a', 'b', '{ y = 2; y }']);
    expect(substitute(tex, [1, 2, 3].map(value), 'en-US')).toBe('{1} + {2.0} + {{x_{1}}} = {3}');
    expect(substitute('no values', [])).toBe('no values');
  });

  it('shows a red ? for an error, a bad format and a result that is not there, and a dash for a missing number', () => {
    const tex = '{{a}} {{b | nope}} {{c | nope}} {{d | int}} {{e}}';
    expect(substitute(tex, [{ kind: 'error', message: '\\secret' }, value(1), { kind: 'none' }, { kind: 'none' }]))
      .toBe('{\\color{red}?} {\\color{red}?} {\\color{red}?} {\\text{—}} {\\color{red}?}');
  });

  it('lets KaTeX choose the parentheses in math, and writes the bare number in text', () => {
    expect(substitute('a - {{x}} \\text{a - {{x}}}', [value(-3), value(-3)])).toBe('a - {\\TextOrMath{-3}{\\left(-3\\right)}} \\text{a - {-3}}');
    expect(substitute('\\text{ {{x | compact}} }', [value(3e20)], 'fa-IR')).not.toContain('\\times');
  });

  it('nests deepest for the value that the check of the limit uses', () => {
    const depth = (n: number) => texDepth(substitute('{{x}}^2', [value(n)]));
    expect(depth(DEEPEST_TEX_VALUE)).toBe(4);
    for (const n of [0, -3, 1e21, 1.5, -1e300]) expect(depth(n)).toBeLessThanOrEqual(4);
  });
});

describe('commands that KaTeX never gets', () => {
  it('are found by their whole name, the first one in the formula', () => {
    expect(texMacro('\\show \\letter \\let \\def')).toBe('let');
    expect(texLogging('\\let \\showcase \\show \\message')).toBe('show');
    // KaTeX reads @ as a letter, so these are other commands.
    expect(texLogging('\\show@x')).toBeUndefined();
    expect(texMacro('\\show@x\\def')).toBe('show@x');
    // After an escaped character the name is over.
    expect(texMacro('\\,@ \\{def \\')).toBeUndefined();
  });

  it('have messages that name them', () => {
    expect(texMacroMessage('let')).toBe("formula defines a macro with \\let; macro definitions aren't supported in ActiveMD math, so it is shown as source");
    expect(texMacroMessage('df@tag')).toBe("formula uses KaTeX's internal command \\df@tag; internal commands (with @) aren't supported in ActiveMD math, so it is shown as source");
    expect(texLoggingMessage('show')).toBe("formula uses console-writing command \\show; logging commands aren't supported in ActiveMD math, so it is shown as source");
  });
});

describe('KaTeX', () => {
  it('gets settings that are safe for untrusted documents', () => {
    const safe = { throwOnError: false, trust: false, strict: 'ignore', maxSize: 50, maxExpand: 1000 };
    expect(katexSettings(true)).toEqual({ ...safe, displayMode: true, output: 'mathml' });
    expect(katexSettings(false, 'htmlAndMathml')).toEqual({ ...safe, displayMode: false, output: 'htmlAndMathml' });
  });

  it('gets the formula with these settings, and its output is the result', () => {
    const renderToString = vi.fn(() => '<math/>');
    expect(renderKatex({ renderToString }, '{'.repeat(MAX_TEX_DEPTH), false, 'htmlAndMathml')).toBe('<math/>');
    expect(renderToString).toHaveBeenCalledExactlyOnceWith('{'.repeat(MAX_TEX_DEPTH), katexSettings(false, 'htmlAndMathml'));
  });

  it('gives the first reason to refuse a formula, and a reason for what it throws', () => {
    const title = (tex: string, error?: Error) => /title="([^"]*)"/.exec(renderKatex({ renderToString: () => { throw error; } }, tex, true))?.[1];
    const deep = '{'.repeat(MAX_TEX_DEPTH + 1);
    expect(title(`${deep}\\show\\def`)).toBe('macro definitions aren&#39;t supported in ActiveMD math');
    expect(title(`${deep}\\show`)).toBe('logging commands aren&#39;t supported in ActiveMD math');
    expect(title(deep)).toBe('the formula is nested too deeply');
    expect(title('x', new RangeError('stack'))).toBe('the formula is nested too deeply');
    expect(title('x', new Error('<secret>'))).toBe('the formula could not be rendered');
  });
});

it('keeps the names of the public entry', () => {
  expect(Object.keys(entry).sort()).toEqual([
    'DEEPEST_TEX_VALUE', 'MAX_TEX_DEPTH', 'PLACEHOLDER', 'TEX_MACRO_COMMANDS', 'TEX_MAY_BE_TOO_DEEP', 'TEX_TOO_DEEP', 'blockSpaceHint',
    'formattedTexNumber', 'katexSettings', 'mathBinding', 'placeholders', 'renderKatex', 'scanPlaceholders', 'substitute', 'texDepth',
    'texLogging', 'texLoggingMessage', 'texMacro', 'texMacroMessage', 'texNumber',
  ]);
});
