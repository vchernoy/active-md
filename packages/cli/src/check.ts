import { createReadStream, fstatSync, readFileSync } from 'node:fs';
import { renderActive, type RenderMessage } from '@vchernoy/remark-active';
import { withinPage } from '@vchernoy/calc';
import { parseScenarios, runScenarios, skippedScenarios, SCENARIO_LIMITS, type ScenarioResult } from './scenarios.js';

/**
 * The renderer bounds the work of formulas, not the amount of Markdown: a megabyte can already take ten seconds or more
 * and over a gigabyte of memory, and a few megabytes can run Node out of it.
 */
export const MAX_BYTES = 1024 * 1024;

const USAGE = 'Usage: activemd check [--json] [--strict] <file.md|-> ...';
const SCENARIO_USAGE = 'Usage: activemd check [--json] [--strict] --scenarios <file.json> <file.md|->';
const HELP = `${USAGE}
${SCENARIO_USAGE}

Checks ActiveMD documents: renders each one with its default values and prints the errors and warnings.
Works offline. Use - to read a document from standard input, and ./-name.md for a file whose name starts with a dash.

Options:
  --json     Print the result as JSON
  --strict   Exit with 1 on warnings too
  --scenarios <file.json>  Check typed scenarios for one document
  --help     Print this help
  --version  Print the version

Exit codes: 0 no errors, 1 document or scenario failure, 2 wrong usage, unreadable file or invalid scenario schema.`;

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

/** Preserve legacy Markdown decoding; the versioned scenario file must be valid UTF-8. */
export async function readInput(file: string): Promise<string> {
  return (await readBytes(file)).toString('utf8');
}

async function readScenarioInput(file: string): Promise<string> {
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

/** Scenario mode has its own argument/output contract; the unflagged path below stays unchanged. */
async function checkScenarios(args: string[], read: Read, json: boolean): Promise<Result> {
  const fail = (error: string): Result => ({ code: 2, output: json ? printable(JSON.stringify({ error })) : printable(error) });
  const [command, ...rest] = args;
  const index = rest.indexOf('--scenarios');
  const scenarioFile = rest[index + 1];
  if (command !== 'check' || index !== rest.lastIndexOf('--scenarios') || !scenarioFile || scenarioFile.startsWith('-'))
    return fail(SCENARIO_USAGE);
  const remaining = rest.filter((_, i) => i !== index && i !== index + 1);
  const options = remaining.filter(arg => arg.startsWith('-') && arg !== '-');
  const documents = remaining.filter(arg => !options.includes(arg));
  if (documents.length !== 1 || !documents[0] || options.some((option, i) => !OPTIONS.includes(option) || options.indexOf(option) !== i))
    return fail(SCENARIO_USAGE);
  let scenarioSource: string, source: string;
  try { scenarioSource = await (read === readInput ? readScenarioInput(scenarioFile) : read(scenarioFile)); }
  catch (error) { return fail(error instanceof TooLarge ? 'Scenario input is larger than 1 MiB.'
    : error instanceof InvalidUtf8 ? 'Scenario input is not valid UTF-8.' : 'Cannot read scenario input.'); }
  if (Buffer.byteLength(scenarioSource) > MAX_BYTES) return fail('Scenario input is larger than 1 MiB.');
  const scenarios = parseScenarios(scenarioSource);
  if (typeof scenarios === 'string') return fail(scenarios);
  try { source = await read(documents[0]); }
  catch (error) { return fail(error instanceof TooLarge ? 'Markdown input is larger than 1 MiB.' : 'Cannot read Markdown input.'); }
  if (Buffer.byteLength(source) > MAX_BYTES) return fail('Markdown input is larger than 1 MiB.');

  let messages: RenderMessage[], results: ScenarioResult[];
  try {
    ({ messages, results } = withinPage(SCENARIO_LIMITS, () => {
      const { messages, program } = renderActive(source, { locale: 'en-US', output: 'htmlAndMathml', quizManifest: true, limits: SCENARIO_LIMITS });
      const blocked = messages.some(({ severity }) => severity === 'error' || options.includes('--strict'));
      return { messages, results: blocked ? skippedScenarios(scenarios) : runScenarios(program, scenarios) };
    }));
  } catch { return fail('Cannot render Markdown input.'); }
  const code = messages.some(({ severity }) => severity === 'error' || options.includes('--strict'))
    || results.some(result => result.status !== 'passed') ? 1 : 0;
  if (json) return { code, output: printable(JSON.stringify({ messages, scenarios: results })) };
  return { code, output: [
    ...lines({ messages }).map(printable),
    ...results.flatMap(({ name, status, problems }) => [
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
  if (args.includes('--scenarios')) return checkScenarios(args, read, json);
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
