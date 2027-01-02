import type { KatexOptions as KatexSettings } from 'katex';
import { texLogging, texMacro } from './tex-commands.js';
import { MAX_TEX_DEPTH, texDepth } from './tex-depth.js';

/** "mathml" (default) needs no CSS or fonts; "htmlAndMathml" needs the host to load KaTeX's CSS. */
export type MathOutput = 'mathml' | 'htmlAndMathml';

/** KaTeX options that are always safe for untrusted documents. */
export function katexSettings(displayMode: boolean, output: MathOutput = 'mathml'): KatexSettings {
  return { displayMode, output, throwOnError: false, trust: false, strict: 'ignore', maxSize: 50, maxExpand: 1000 };
}

/**
 * Render TeX with KaTeX and never throw. KaTeX reports parse errors in place itself, but its
 * recursive parser can overflow the stack on very deep nesting (#244). A formula that exceeds
 * {@link MAX_TEX_DEPTH} (#243), defines a macro ({@link texMacro}, #250), or writes to the console
 * ({@link texLogging}, #405) is not handed to KaTeX at all; it and anything KaTeX still throws become the same red error KaTeX
 * shows for a parse error, with the source as text.
 */
export function renderKatex(k: { renderToString(tex: string, options?: KatexSettings): string }, tex: string, displayMode: boolean, output?: MathOutput): string {
  const escape = (text: string): string => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const error = (reason: string): string => `<span class="katex-error" title="${escape(reason)}" style="color:#cc0000">${escape(tex)}</span>`;
  if (texMacro(tex) !== undefined) return error("macro definitions aren't supported in ActiveMD math");
  if (texLogging(tex) !== undefined) return error("logging commands aren't supported in ActiveMD math");
  if (texDepth(tex) > MAX_TEX_DEPTH) return error('the formula is nested too deeply');
  try { return k.renderToString(tex, katexSettings(displayMode, output)); }
  catch (e) { return error(e instanceof RangeError ? 'the formula is nested too deeply' : 'the formula could not be rendered'); }
}
