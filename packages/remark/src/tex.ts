/**
 * Formulas with `{{…}}`: shared by the server render and the browser runtime, so both show the same.
 *
 * This is the public entry `@vchernoy/remark-active/tex`; each part has a module of its own.
 */
export { numericBinding as mathBinding, type NumericBinding as MathBinding } from './numeric-binding.js';
export { PLACEHOLDER, blockSpaceHint, scanPlaceholders, type PlaceholderMatch, type PlaceholderScan } from './placeholder-scan.js';

/* Results in a formula. */
export { formattedTexNumber, texNumber } from './tex-number.js';
export { placeholders, substitute } from './formula-values.js';

/* What keeps KaTeX safe for untrusted documents. */
export { DEEPEST_TEX_VALUE, MAX_TEX_DEPTH, TEX_MAY_BE_TOO_DEEP, TEX_TOO_DEEP, texDepth } from './tex-depth.js';
export { TEX_MACRO_COMMANDS, texLogging, texLoggingMessage, texMacro, texMacroMessage } from './tex-commands.js';
export { katexSettings, renderKatex, type MathOutput } from './katex-render.js';
