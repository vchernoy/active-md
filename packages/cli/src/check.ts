import { createReadStream, fstatSync, readFileSync } from 'node:fs';
import { renderActive, type RenderMessage } from '@vchernoy/remark-active';

/**
 * The renderer bounds the work of formulas, not the amount of Markdown: a megabyte can already take ten seconds or more
 * and over a gigabyte of memory, and a few megabytes can run Node out of it.
 */
export const MAX_BYTES = 1024 * 1024;

const USAGE = 'Usage: activemd check [--json] [--strict] <file.md|-> ...';
const HELP = `${USAGE}

Checks ActiveMD documents: renders each one with its default values and prints the errors and warnings.
Works offline. Use - to read a document from standard input, and ./-name.md for a file whose name starts with a dash.

Options:
  --json     Print the result as JSON
  --strict   Exit with 1 on warnings too
  --help     Print this help
  --version  Print the version

Exit codes: 0 no errors, 1 errors in a document, 2 wrong usage or a document that cannot be read.`;

const OPTIONS = ['--json', '--strict'];

export interface Result { code: 0 | 1 | 2; output: string }
type Read = (file: string) => string | Promise<string>;
type Checked = { messages: RenderMessage[] } | { error: string };

class TooLarge extends Error {}

/** The text of a file, or of standard input for `-`. Reads no more than the limit, whatever the file's size says. */
export async function readInput(file: string): Promise<string> {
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
  return Buffer.concat(chunks).toString('utf8');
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

/** Runs the command with its arguments. `read` gives the text of one file. */
export async function run(args: string[], read: Read = readInput): Promise<Result> {
  if (args.includes('--help')) return { code: 0, output: HELP };
  if (args.includes('--version')) {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    return { code: 0, output: version };
  }

  const json = args.includes('--json');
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
