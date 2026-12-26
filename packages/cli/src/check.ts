import { createReadStream, fstatSync, readFileSync } from 'node:fs';
import { renderActive, type RenderMessage } from '@vchernoy/remark-active';
import { DEFAULT_LIMITS, pageStepsUsed, prepareModules, withinPage, type ModuleEntry } from '@vchernoy/calc';
import { parseScenarios, runScenarios, skippedScenarios, SCENARIO_LIMITS, type ScenarioResult } from './scenarios.js';
import { parseModules } from './modules.js';

/**
 * The renderer bounds the work of formulas, not the amount of Markdown: a megabyte can already take ten seconds or more
 * and over a gigabyte of memory, and a few megabytes can run Node out of it.
 */
export const MAX_BYTES = 1024 * 1024;

const USAGE = 'Usage: activemd check [--json] [--strict] <file.md|-> ...';
const SCENARIO_USAGE = 'Usage: activemd check [--json] [--strict] --scenarios <file.json> <file.md|->';
const MODULE_USAGE = 'Usage: activemd check [--json] [--strict] --modules <file.json> [--scenarios <file.json>] <file.md|->';
const HELP = `${USAGE}
${SCENARIO_USAGE}
${MODULE_USAGE}

Checks ActiveMD documents: renders each one with its default values and prints the errors and warnings.
Works offline. Use - to read a document from standard input, and ./-name.md for a file whose name starts with a dash.

Options:
  --json     Print the result as JSON
  --strict   Exit with 1 on warnings too
  --scenarios <file.json>  Check typed scenarios for one document
  --modules <file.json>    Check one document with an explicit inline module snapshot
  --help     Print this help
  --version  Print the version

Exit codes: 0 no errors, 1 document or scenario failure, 2 wrong usage, unreadable file or invalid scenario or module schema.`;

const OPTIONS = ['--json', '--strict'];

export interface Result { code: 0 | 1 | 2; output: string }
type Read = (file: string) => string | Promise<string>;
type Checked = { messages: RenderMessage[] } | { error: string };

class TooLarge extends Error {}
class InvalidUtf8 extends Error {}

/** Read bounded bytes of a file or stdin, whatever the file size says. */
async function readBytes(file: string): Promise<Buffer> {
  // process.stdin is empty, without an error, when standard input is a folder.
  if (file === '-' && fstatSync(0).isDirectory()) throw new Error('Standard input is a folder');
  // Not readFileSync(0): it fails when the program that writes to the pipe is slower than this one.
  const stream: AsyncIterable<Buffer> = file === '-' ? process.stdin : createReadStream(file);
  const chunks = [];
  let length = 0;
  for await (const chunk of stream) {
    chunks.push(chunk);
    length += chunk.length;
    if (length > MAX_BYTES) throw new TooLarge();
  }
  return Buffer.concat(chunks);
}

/** Preserve legacy Markdown decoding; versioned JSON files must be valid UTF-8. */
export async function readInput(file: string): Promise<string> {
  return (await readBytes(file)).toString('utf8');
}

async function readJsonInput(file: string): Promise<string> {
  const bytes = await readBytes(file);
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new InvalidUtf8(); }
}

/**
 * Control characters and invisible direction marks, as \uXXXX. File names and the text that a diagnostic quotes can
 * hold them, and they could rewrite the terminal. In JSON output they can only be inside a string, where the escape
 * means the same character.
 */
const printable = (text: string) =>
  text.replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

async function checkFile(file: string, read: Read): Promise<Checked> {
  let source;
  try {
    source = await read(file);
  } catch (error) {
    return { error: error instanceof TooLarge ? 'Markdown input is larger than 1 MiB.' : 'Cannot read Markdown input.' };
  }
  try {
    return { messages: renderActive(source, { locale: 'en-US', output: 'htmlAndMathml', quizManifest: true }).messages };
  } catch {
    return { error: 'Cannot render Markdown input.' };
  }
}

function lines(checked: Checked): string[] {
  if ('error' in checked) return [checked.error];
  if (!checked.messages.length) return ['OK'];
  return checked.messages.map(({ line, column, severity, message }) =>
    [line, column, severity, message].filter(part => part != null).join(': '));
}

/** Explicit files opt into a single-document mode; the ordinary multi-file path below stays unchanged. */
async function checkExplicitInputs(args: string[], read: Read, json: boolean): Promise<Result> {
  const fail = (error: string): Result => ({ code: 2, output: json ? printable(JSON.stringify({ error })) : printable(error) });
  const [command, ...rest] = args;
  const usage = rest.includes('--modules') ? MODULE_USAGE : SCENARIO_USAGE;
  const files = new Map<string, string>();
  const consumed = new Set<number>();
  if (command !== 'check') return fail(usage);
  for (const flag of ['--scenarios', '--modules']) {
    const index = rest.indexOf(flag);
    if (index < 0) continue;
    const file = rest[index + 1];
    if (index !== rest.lastIndexOf(flag) || !file || file.startsWith('-')) return fail(usage);
    files.set(flag, file);
    consumed.add(index);
    consumed.add(index + 1);
  }
  const remaining = rest.filter((_, i) => !consumed.has(i));
  const options = remaining.filter(arg => arg.startsWith('-') && arg !== '-');
  const documents = remaining.filter(arg => !options.includes(arg));
  if (documents.length !== 1 || !documents[0] || options.some((option, i) => !OPTIONS.includes(option) || options.indexOf(option) !== i))
    return fail(usage);

  /** Explicit JSON files share the strict decoder and independent streamed byte limits. */
  const readJson = async (file: string, kind: 'Scenario' | 'Module'): Promise<{ source: string } | { error: string }> => {
    try {
      const source = await (read === readInput ? readJsonInput(file) : read(file));
      return Buffer.byteLength(source) > MAX_BYTES
        ? { error: kind + ' input is larger than 1 MiB.' } : { source };
    } catch (error) {
      return { error: error instanceof TooLarge ? kind + ' input is larger than 1 MiB.'
        : error instanceof InvalidUtf8 ? kind + ' input is not valid UTF-8.'
        : 'Cannot read ' + kind.toLowerCase() + ' input.' };
    }
  };
  let scenarios: Exclude<ReturnType<typeof parseScenarios>, string> | undefined, entries: ModuleEntry[] | undefined;
  const scenarioFile = files.get('--scenarios'), moduleFile = files.get('--modules');
  if (scenarioFile) {
    const input = await readJson(scenarioFile, 'Scenario');
    if ('error' in input) return fail(input.error);
    const parsed = parseScenarios(input.source);
    if (typeof parsed === 'string') return fail(parsed);
    scenarios = parsed;
  }
  if (moduleFile) {
    const input = await readJson(moduleFile, 'Module');
    if ('error' in input) return fail(input.error);
    const parsed = parseModules(input.source);
    if (typeof parsed === 'string') return fail(parsed);
    entries = parsed;
  }
  let source: string;
  try { source = await read(documents[0]); }
  catch (error) { return fail(error instanceof TooLarge ? 'Markdown input is larger than 1 MiB.' : 'Cannot read Markdown input.'); }
  if (Buffer.byteLength(source) > MAX_BYTES) return fail('Markdown input is larger than 1 MiB.');

  let messages: RenderMessage[], results: ScenarioResult[] | undefined;
  const limits = scenarios ? SCENARIO_LIMITS : DEFAULT_LIMITS;
  try {
    const checked = withinPage(limits, (): { messages: RenderMessage[]; results?: ScenarioResult[] } | { error: string } => {
      // Preparation, combined render and all scenarios belong to one bounded page.
      let modules: Extract<ReturnType<typeof prepareModules>, { ok: true }> | undefined;
      if (entries) {
        try {
          const prepared = prepareModules(entries, limits);
          if (!prepared.ok || pageStepsUsed() >= 1) return { error: 'Cannot prepare module snapshot.' };
          modules = prepared;
        } catch { return { error: 'Cannot prepare module snapshot.' }; }
      }
      const { messages: rawMessages, program } = renderActive(source, {
        locale: 'en-US', output: 'htmlAndMathml', quizManifest: true, limits,
        ...(modules ? { modules } : {}),
      });
      // Even a diagnostic at an authored document position can quote a value
      // resolved from the module snapshot (for example a choice domain).
      // Module mode therefore withholds ALL renderer message text, not just
      // diagnostics whose source is a module. Keep severity and available
      // numeric document coordinates; no-module output is unchanged.
      const messages = modules ? rawMessages.map(({ severity, line, column }): RenderMessage => ({
        severity, message: 'Diagnostic details withheld for module-enabled check.',
        ...(line != null ? { line } : {}), ...(column != null ? { column } : {}),
      })) : rawMessages;
      if (modules && pageStepsUsed() >= 1)
        messages.push({ severity: 'error', message: 'Module check work limit exceeded.' });
      const blocked = messages.some(({ severity }) => severity === 'error' || options.includes('--strict'));
      return { messages, ...(scenarios ? { results: blocked ? skippedScenarios(scenarios) : runScenarios(program, scenarios) } : {}) };
    });
    if ('error' in checked) return fail(checked.error);
    ({ messages, results } = checked);
  } catch { return fail('Cannot render Markdown input.'); }
  const code = messages.some(({ severity }) => severity === 'error' || options.includes('--strict'))
    || results?.some(result => result.status !== 'passed') ? 1 : 0;
  if (json) return { code, output: printable(JSON.stringify({ messages, ...(results ? { scenarios: results } : {}) })) };
  return { code, output: [
    ...lines({ messages }).map(printable),
    ...(results ?? []).flatMap(({ name, status, problems }) => [
      printable(`Scenario ${name}: ${status.toUpperCase()}`),
      ...problems.map(({ field, message }) => printable(field === undefined ? message : `  ${field}: ${message}`)),
    ]),
  ].join('\n') };
}

/** Runs the command with its arguments. `read` gives the text of one file. */
export async function run(args: string[], read: Read = readInput): Promise<Result> {
  if (args.includes('--help')) return { code: 0, output: HELP };
  if (args.includes('--version')) {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    return { code: 0, output: version };
  }

  const json = args.includes('--json');
  if (args.includes('--scenarios') || args.includes('--modules')) return checkExplicitInputs(args, read, json);
  const [command, ...rest] = args;
  const options = rest.filter(arg => arg.startsWith('-') && arg !== '-');
  const files = rest.filter(arg => !options.includes(arg));
  if (command !== 'check' || !files.length || files.includes('')
    || options.some((option, i) => !OPTIONS.includes(option) || options.indexOf(option) !== i)
    || files.indexOf('-') !== files.lastIndexOf('-')) {
    return { code: 2, output: json ? JSON.stringify({ error: USAGE }) : USAGE };
  }

  const strict = options.includes('--strict');
  const results: { file: string; checked: Checked }[] = [];
  for (const file of files) results.push({ file, checked: await checkFile(file, read) });
  const code = Math.max(...results.map(({ checked }) => 'error' in checked ? 2
    : checked.messages.some(({ severity }) => strict || severity === 'error') ? 1 : 0)) as Result['code'];

  const several = results.length > 1;
  if (json) {
    const objects = results.map(({ file, checked }) => several ? { file, ...checked } : checked);
    return { code, output: printable(JSON.stringify(several ? objects : objects[0])) };
  }
  return {
    code,
    output: results.flatMap(({ file, checked }) =>
      lines(checked).map(line => printable(several ? `${file}: ${line}` : line))).join('\n'),
  };
}
