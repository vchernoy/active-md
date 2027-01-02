import type { RenderMessage } from '@vchernoy/remark-active';
import type { ExplicitResult, StandardResult } from './evaluate.js';
import type { ScenarioResult } from './scenarios.js';

/** What the command prints, and its exit code. */
export interface Result { code: 0 | 1 | 2; output: string }

/**
 * Control characters and invisible direction marks, as \uXXXX. File names and the text that a diagnostic quotes can
 * hold them, and they could rewrite the terminal. In JSON output they can only be inside a string, where the escape
 * means the same character.
 */
const printable = (text: string) =>
  text.replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

const printJson = (value: unknown): string => printable(JSON.stringify(value));

function lines(checked: StandardResult): string[] {
  if ('error' in checked) return [checked.error];
  if (!checked.messages.length) return ['OK'];
  return checked.messages.map(({ line, column, severity, message }) =>
    [line, column, severity, message].filter(part => part != null).join(': '));
}

const scenarioLines = ({ name, status, problems }: ScenarioResult): string[] => [
  `Scenario ${name}: ${status.toUpperCase()}`,
  ...problems.map(({ field, message }) => (field === undefined ? message : `  ${field}: ${message}`)),
];

const isFailure = (messages: readonly RenderMessage[], strict: boolean): boolean => messages.some(({ severity }) => strict || severity === 'error');

/** The command was called wrongly, or an input is unusable. */
export const reportError = (error: string, json: boolean): Result => ({ code: 2, output: json ? printJson({ error }) : printable(error) });

/** The results of documents checked on their own, in the order of the arguments. The file names are printed only for several. */
export function reportDocuments(results: readonly { file: string; checked: StandardResult }[], strict: boolean, json: boolean): Result {
  const code = Math.max(...results.map(({ checked }) => ('error' in checked ? 2 : isFailure(checked.messages, strict) ? 1 : 0))) as Result['code'];
  const several = results.length > 1;
  if (json) {
    const objects = results.map(({ file, checked }) => (several ? { file, ...checked } : checked));
    return { code, output: printJson(several ? objects : objects[0]) };
  }
  return { code, output: results.flatMap(({ file, checked }) => lines(checked).map(line => printable(several ? `${file}: ${line}` : line))).join('\n') };
}

/** The result of one document with a module snapshot or scenarios. */
export function reportExplicit(checked: ExplicitResult, strict: boolean, json: boolean): Result {
  if ('error' in checked) return reportError(checked.error, json);
  const { messages, results } = checked;
  const code = isFailure(messages, strict) || results?.some(result => result.status !== 'passed') ? 1 : 0;
  if (json) return { code, output: printJson({ messages, ...(results ? { scenarios: results } : {}) }) };
  return { code, output: [...lines({ messages }), ...(results ?? []).flatMap(scenarioLines)].map(printable).join('\n') };
}
