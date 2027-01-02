import type { Program } from '@vchernoy/calc';
import type { LeafDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { showChoice } from './choice-check.js';
import type { Session } from './directive-context.js';

export type LiteralNameContext = {
  program: Pick<Program, 'strings'>;
  session: Pick<Session, 'compileDisplay'>;
  file: VFile;
  textInputs: { has(name: string): boolean };
};

/**
 * A string option's value is literal text, while a numeric option's value=NAME is evaluated (#603). A warning when the
 * unquoted `value` names a string constant with another value: the author probably meant that value. `listed`: the only
 * strings that the input takes, if it lists them.
 */
export function literalNameWarning(option: LeafDirective, value: string, listed: ReadonlySet<string> | undefined, { program, session, file, textInputs }: LiteralNameContext): string | undefined {
  if (!program.strings?.has(value) || textInputs.has(value)) return undefined;
  const compiled = session.compileDisplay(value, 'control-attribute');
  if (compiled.diagnostics.length || compiled.deps.size) return undefined;
  const result = compiled.evaluate();
  if (result.kind !== 'string' || result.value === value) return undefined;
  // The input's domain lists the text and not the constant's value: the text is what was meant.
  if (listed?.has(value) && !listed.has(result.value)) return undefined;
  if (!isUnquoted(option, file)) return undefined;
  return `option value ${value} is the literal text "${value}", not the Calc value ${value} (${showChoice(result.value)}); write value="${value}" if the text is meant`;
}

/** value=VOO and value="VOO" are the same attribute; only the source after the label tells them apart. */
function isUnquoted(option: LeafDirective, file: VFile): boolean {
  const from = option.children.at(-1)?.position?.end.offset, to = option.position?.end.offset;
  return from !== undefined && to !== undefined && !/^\s*\]\{\s*value\s*=\s*["']/.test(String(file.value).slice(from, to));
}
