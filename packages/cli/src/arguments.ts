import { MODULE_USAGE, SCENARIO_USAGE, USAGE } from './help.js';

export const MAX_TIMEOUT_MS = 600_000;

type CheckOptions = { strict: boolean; timeoutMs: number | undefined };

/** Check documents on their own, in this order. */
export type DocumentsRequest = CheckOptions & { kind: 'documents'; files: string[] };
/** Check one document with a module snapshot, scenarios or both. */
export type ExplicitRequest = CheckOptions & { kind: 'explicit'; file: string; scenarioFile: string | undefined; moduleFile: string | undefined };

/** What the arguments ask for. `usage`: they don't fit, and it says how to call the command. */
export type Request = { kind: 'help' } | { kind: 'version' } | { kind: 'usage'; usage: string } | DocumentsRequest | ExplicitRequest;

const OPTIONS = ['--json', '--strict'];

/** Extract optional `--timeout <ms>` (strict integer 1..600000), returning the remaining tokens. */
function extractTimeout(rest: string[]): { timeoutMs: number | undefined; rest: string[] } | undefined {
  const index = rest.indexOf('--timeout');
  if (index < 0) return { timeoutMs: undefined, rest };
  if (index > 0 && (rest[index - 1] === '--scenarios' || rest[index - 1] === '--modules')) return undefined;
  const raw = rest[index + 1];
  if (index !== rest.lastIndexOf('--timeout') || !raw || !/^[1-9]\d{0,5}$/.test(raw)) return undefined;
  const timeoutMs = Number(raw);
  if (timeoutMs > MAX_TIMEOUT_MS) return undefined;
  return { timeoutMs, rest: rest.filter((_, i) => i !== index && i !== index + 1) };
}

/** Find a flag and the file after it: no places when the flag isn't there, and undefined when it has no file or is repeated. */
function findFile(rest: string[], flag: '--scenarios' | '--modules'): { file: string | undefined; places: number[] } | undefined {
  const index = rest.indexOf(flag);
  if (index < 0) return { file: undefined, places: [] };
  const file = rest[index + 1];
  if (index !== rest.lastIndexOf(flag) || !file || file.startsWith('-')) return undefined;
  return { file, places: [index, index + 1] };
}

/** Split the other tokens into options, each known and given once, and documents. */
function splitOptions(rest: string[]): { strict: boolean; files: string[] } | undefined {
  const options = rest.filter(arg => arg.startsWith('-') && arg !== '-');
  if (options.some((option, i) => !OPTIONS.includes(option) || options.indexOf(option) !== i)) return undefined;
  return { strict: options.includes('--strict'), files: rest.filter(arg => !options.includes(arg)) };
}

function parseDocuments(tokens: string[]): DocumentsRequest | undefined {
  const timeout = extractTimeout(tokens);
  const split = timeout && splitOptions(timeout.rest);
  if (!split) return undefined;
  const { strict, files } = split;
  if (!files.length || files.includes('') || files.indexOf('-') !== files.lastIndexOf('-')) return undefined;
  return { kind: 'documents', files, strict, timeoutMs: timeout.timeoutMs };
}

function parseExplicit(tokens: string[]): ExplicitRequest | undefined {
  const timeout = extractTimeout(tokens);
  if (!timeout) return undefined;
  const { timeoutMs, rest } = timeout;
  // Look for both in the same tokens: in `--modules --scenarios s.json m.json`, without the scenarios m.json would follow --modules.
  const scenarios = findFile(rest, '--scenarios'), modules = findFile(rest, '--modules');
  if (!scenarios || !modules) return undefined;
  const taken = [...scenarios.places, ...modules.places];
  const split = splitOptions(rest.filter((_, i) => !taken.includes(i)));
  const [file, ...more] = split?.files ?? [];
  if (!split || !file || more.length) return undefined;
  return { kind: 'explicit', file, scenarioFile: scenarios.file, moduleFile: modules.file, strict: split.strict, timeoutMs };
}

/** Read the arguments of the command. `--json` is not part of the request: it only changes the output, also after wrong usage. */
export function parseArguments(args: string[]): Request {
  if (args.includes('--help')) return { kind: 'help' };
  if (args.includes('--version')) return { kind: 'version' };
  const [command, ...tokens] = args;
  const explicit = args.includes('--scenarios') || args.includes('--modules');
  const request = command !== 'check' ? undefined : explicit ? parseExplicit(tokens) : parseDocuments(tokens);
  return request ?? { kind: 'usage', usage: !explicit ? USAGE : tokens.includes('--modules') ? MODULE_USAGE : SCENARIO_USAGE };
}
