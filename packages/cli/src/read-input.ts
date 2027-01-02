import { createReadStream, fstatSync } from 'node:fs';

/**
 * The renderer bounds the work of formulas, not the amount of Markdown: a megabyte can already take ten seconds or more
 * and over a gigabyte of memory, and a few megabytes can run Node out of it.
 */
export const MAX_BYTES = 1024 * 1024;

/** Gives the text of one file. */
export type Read = (file: string) => string | Promise<string>;

/** The text of an input, or why there is none; nothing about the file or the cause. */
export type Input = { source: string } | { error: string };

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

const tooLarge = (kind: string): Input => ({ error: `${kind} input is larger than 1 MiB.` });

/** Hold a text to the limit too: a `read` of the host has none of its own, and decoding can make a text longer. */
export const withinLimit = (source: string, kind: string): Input => (Buffer.byteLength(source) > MAX_BYTES ? tooLarge(kind) : { source });

export async function readMarkdown(file: string, read: Read): Promise<Input> {
  try {
    return { source: await read(file) };
  } catch (error) {
    return error instanceof TooLarge ? tooLarge('Markdown') : { error: 'Cannot read Markdown input.' };
  }
}

/** Explicit JSON files share the strict decoder and independent streamed byte limits. */
export async function readJson(file: string, kind: 'Scenario' | 'Module', read: Read): Promise<Input> {
  try {
    return withinLimit(await (read === readInput ? readJsonInput(file) : read(file)), kind);
  } catch (error) {
    if (error instanceof TooLarge) return tooLarge(kind);
    return { error: error instanceof InvalidUtf8 ? `${kind} input is not valid UTF-8.` : `Cannot read ${kind.toLowerCase()} input.` };
  }
}
