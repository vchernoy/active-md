import katex from 'katex';
import { expect, it, vi } from 'vitest';
import { renderActive, renderKatex } from '../src/index.js';
import { katexSettings } from '../src/katex-render.js';
import { texLogging } from '../src/tex.js';

it.each(['message', 'errmessage', 'show'])('refuses the whole logging command %s before KaTeX', name => {
  const renderToString = vi.fn(() => 'unexpected renderer call');
  const tex = `\\${name}{<sample>}`;
  expect(texLogging(tex)).toBe(name);
  expect(renderKatex({ renderToString }, tex, false)).toContain('logging commands aren&#39;t supported in ActiveMD math');
  expect(renderKatex({ renderToString }, tex, true)).toContain('&#60;sample&#62;');
  expect(renderToString).not.toHaveBeenCalled();
});

it.each([
  '\\messages', '\\showcase', '\\errmessages', '\\Message', '\\\\message',
  'x % \\message{sample}', '\\verb|\\message{sample}|', '\\verb*+\\show+',
])('leaves literal or different command names alone: %s', tex => {
  expect(texLogging(tex)).toBeUndefined();
});

it('checks after comments and verbatim text and reports positioned server diagnostics without logging', () => {
  expect(texLogging('% \\message{x}\n\\errmessage{y}')).toBe('errmessage');
  expect(texLogging('\\verb|\\show| \\message{x}')).toBe('message');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const result = renderActive('Inline $\\message{sample}$ here.\n\n$$\\errmessage{sample}$$\n\n$\\show x$');
    expect(result.messages.map(m => [m.severity, m.line, m.column])).toEqual([['error', 1, 8], ['error', 3, 1], ['error', 5, 1]]);
    expect(result.messages.map(m => m.message)).toEqual(['message', 'errmessage', 'show'].map(name => `formula uses console-writing command \\${name}; logging commands aren't supported in ActiveMD math, so it is shown as source`));
    expect(result.html.match(/class="katex-error"/g)).toHaveLength(3);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); }
});

it('finds a command wherever KaTeX would run it, also after text that only looks literal', () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    for (const tex of [
      // A \\verb that nothing ends, and a % with an accent, in an argument that KaTeX drops.
      '\\TextOrMath{\\verb|}{\\message{x}}', '\\TextOrMath{\\verb*|}{\\message{x}}', '\\TextOrMath{\\verb|}{\\message{x}\n|}', '\\TextOrMath\\verb|\\message{x}', '\\TextOrMath{%\u0301}{\\message{x}}',
      // Arguments in which a % is a character.
      '\\url{%}\\message{x}', '\\url{a%20b}\\message{x}', '\\href{%}{\\message{x}}', '\\includegraphics{%}\\message{x}', '\\includegraphics[%]{a}\\message{x}',
      ...['htmlClass', 'htmlId', 'htmlStyle', 'htmlData'].map(name => `\\${name}{a=%}{\\message{x}}`),
      '% \\verb\n\\url{%}\\message{x}\n',
    ]) {
      expect(texLogging(tex), tex).toBe('message');
      expect(renderKatex(katex, tex, false), tex).toContain('logging commands aren&#39;t supported');
      expect(log, tex).not.toHaveBeenCalled();
      // Without the check KaTeX runs the command, so the examples are real.
      katex.renderToString(tex, katexSettings(false));
      expect(log, tex).toHaveBeenCalled();
      log.mockClear();
    }
  } finally { log.mockRestore(); }
});

it('still reads comments and verbatim text as literal where KaTeX does', () => {
  for (const tex of ['x % \\message{x}', '\\urls{%} % \\message{x}', '\\url{a} \\verb|\\message{x}|', '\\verb|%| x', '\\url{a%20b}', 'x % see \\href or \\message{x}', 'a\\\\url % \\message{x}', 'x % \\message{x}\n\\url{a}']) expect(texLogging(tex), tex).toBeUndefined();
  // Which of these is a comment can't be known, so the command can't be named in a comment after \\url.
  expect(texLogging('\\url{a} % \\message{x}')).toBe('message');
});
