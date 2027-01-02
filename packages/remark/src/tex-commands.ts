import { lettersEnd, readTex } from './tex-source.js';

/**
 * The TeX commands that define macros (#250). A macro can build nesting or work that the source
 * doesn't show, so `texDepth` can't bound it; formulas that define one are refused instead.
 */
export const TEX_MACRO_COMMANDS: readonly string[] = ['def', 'gdef', 'edef', 'xdef', 'let', 'futurelet', 'global', 'newcommand', 'renewcommand', 'providecommand'];
const macroCommands = new Set(TEX_MACRO_COMMANDS);

/** Commands that write to the console (#405). */
const loggingCommands = new Set(['message', 'errmessage', 'show']);

/** Commands with an argument in which KaTeX reads `%` as a character, such as `\url{a%20b}`. */
const PERCENT_IS_TEXT = /\\(?:url|href|includegraphics|html(?:Class|Id|Style|Data))(?![a-zA-Z@])/;

/**
 * The first macro-defining command in a formula (`'newcommand'` for `\newcommand`), or undefined. A KaTeX
 * internal command (a name with `@`, such as `\df@tag`) counts too: `\tag{\df@tag}` makes the internal
 * `\gdef\df@tag` refer to itself, which builds unbounded expansion without a visible `\def` (#404 review).
 */
export function texMacro(tex: string): string | undefined {
  return findCommand(tex, name => macroCommands.has(name) || name.includes('@'));
}

/** The positioned message for a formula that defines a macro with `\\name`. */
export const texMacroMessage = (name: string): string => name.includes('@')
  ? `formula uses KaTeX's internal command \\${name}; internal commands (with @) aren't supported in ActiveMD math, so it is shown as source`
  : `formula defines a macro with \\${name}; macro definitions aren't supported in ActiveMD math, so it is shown as source`;

/** The first command in a formula that writes to the console, or undefined. These are never handed to KaTeX (#405). */
export function texLogging(tex: string): string | undefined {
  return findCommand(tex, name => loggingCommands.has(name));
}

/** The positioned message for a formula that writes to the console with `\\name`. */
export const texLoggingMessage = (name: string): string =>
  `formula uses console-writing command \\${name}; logging commands aren't supported in ActiveMD math, so it is shown as source`;

/**
 * The name of the first command that matches. Names are whole control words, as KaTeX reads them, so `\definecolor`
 * and `\letter` are not `\def` and `\let`, nor is `\\def` (a line break, then text). Comments and `\verb` texts never
 * run commands, but a formula with a {@link PERCENT_IS_TEXT} command is read as if it had no comments: which `%` starts
 * one depends on what KaTeX does with the arguments, and a command after the others must not be missed.
 */
function findCommand(tex: string, matches: (name: string) => boolean): string | undefined {
  const comments = !PERCENT_IS_TEXT.test(tex);
  for (let at = 0; at < tex.length;) {
    if (!comments && tex[at] === '%') { at++; continue; }
    const piece = readTex(tex, at);
    if (piece.kind === 'command') {
      const name = controlWord(tex, at + 1);
      if (matches(name)) return name;
    }
    at = piece.end;
  }
  return undefined;
}

/** The command name that starts at `start`, empty for an escaped character. KaTeX reads `@` as a letter in it. */
function controlWord(tex: string, start: number): string {
  let end = lettersEnd(tex, start);
  while (tex[end] === '@') end = lettersEnd(tex, end + 1);
  return tex.slice(start, end);
}
