import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_BYTES, readInput, run } from '../src/check.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const example = join(root, 'examples/compound-interest.md');
const check = (args: string[], read?: (file: string) => string | Promise<string>) => run(['check', ...args], read);

const GOOD = '```calc\nx = 3\n```\n\nPrivate note :value[x]';
const BROKEN = GOOD.replace('[x]', '[y]');
const WARNS = ':::::';
/** Reads documents by name from a table; any other name fails, as a missing file does. */
const from = (documents: Record<string, string>) => (file: string) => {
  const text = documents[file];
  if (text === undefined) throw new Error('ENOENT: Private path');
  return text;
};

describe('one document', () => {
  it('gives the same result from disk and stdin, without the text or HTML', async () => {
    const result = await check([example, '--json']);
    expect(result).toEqual({ code: 0, output: '{"messages":[]}' });
    expect(await check(['--json', '-'], file => {
      expect(file).toBe('-');
      return readFileSync(example, 'utf8');
    })).toEqual(result);
  });

  it('locates a broken binding in prose, then accepts its repair', async () => {
    const result = await check(['-', '--json'], () => BROKEN);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.output)).toEqual({ messages: [
      { severity: 'error', message: 'unknown name "y"', line: 5, column: 14 },
    ] });
    expect(await check(['-'], () => GOOD)).toEqual({ code: 0, output: 'OK' });
  });

  it('prints located warnings, which fail only with --strict', async () => {
    const result = await check(['-'], () => WARNS);
    expect(result.code).toBe(0);
    expect(result.output).toMatch(/^1: 1: warning: /);
    expect(await check(['--strict', '-'], () => WARNS)).toEqual({ code: 1, output: result.output });
    expect(await check(['--strict', '-'], () => GOOD)).toEqual({ code: 0, output: 'OK' });
  });

  it('checks the README starter, and names the closest name when its result is misspelled (#613)', async () => {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    const starter = /smallest useful document[^`]*````markdown\n([\s\S]*?)````/.exec(readme)![1]!;
    expect(await check(['-'], () => starter)).toEqual({ code: 0, output: 'OK' });
    const shown = /The message gives the line[^`]*```text\n(.*)\n```/.exec(readme)![1]!;
    expect(await check(['-'], () => starter.replace('[total]', '[totl]'))).toEqual({ code: 1, output: shown });
  });
});

describe('several documents', () => {
  const read = from({ 'good.md': GOOD, 'broken.md': BROKEN, 'warns.md': WARNS });

  it('names the file on every line and exits with the worst code', async () => {
    expect(await check(['good.md', 'broken.md'], read)).toEqual({
      code: 1, output: 'good.md: OK\nbroken.md: 5: 14: error: unknown name "y"',
    });
    // A document that cannot be read does not stop the others.
    expect(await check(['missing.md', 'broken.md', 'good.md'], read)).toEqual({
      code: 2, output: 'missing.md: Cannot read Markdown input.\nbroken.md: 5: 14: error: unknown name "y"\ngood.md: OK',
    });
    expect((await check(['good.md', 'warns.md'], read)).code).toBe(0);
    expect((await check(['good.md', 'warns.md', '--strict'], read)).code).toBe(1);
  });

  it('gives one JSON object per file, in the order of the arguments', async () => {
    const result = await check(['good.md', '--json', 'missing.md', 'broken.md'], read);
    expect(result.code).toBe(2);
    expect(JSON.parse(result.output)).toEqual([
      { file: 'good.md', messages: [] },
      { file: 'missing.md', error: 'Cannot read Markdown input.' },
      { file: 'broken.md', messages: [{ severity: 'error', message: 'unknown name "y"', line: 5, column: 14 }] },
    ]);
  });
});

describe('usage', () => {
  it('rejects wrong arguments before reading anything', async () => {
    const read = () => { throw new Error('read'); };
    for (const args of [
      [], ['check'], ['lint', 'a.md'], ['a.md'], ['check', ''], ['check', 'a.md', ''], ['check', '--bad', 'a.md'], ['check', '-j', 'a.md'],
      ['check', '--strict'], ['check', '--strict', '--strict', 'a.md'], ['check', '-', '-'],
    ]) {
      const result = await run(args, read);
      expect(result, args.join(' ')).toEqual({ code: 2, output: expect.stringMatching(/^Usage: activemd check .*$/) });
      const json = await run([...args, '--json'], read);
      expect(json.code).toBe(2);
      expect(JSON.parse(json.output)).toEqual({ error: result.output });
    }
    expect((await run(['check', '--json', '--json', 'a.md'], read)).code).toBe(2);
  });

  it('prints help and the version of the package', async () => {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(await run(['--version'])).toEqual({ code: 0, output: version });
    for (const args of [['--help'], ['check', '--help']]) {
      expect(await run(args)).toEqual({ code: 0, output: expect.stringMatching(/--json[\s\S]*--strict[\s\S]*--help[\s\S]*--version/) });
    }
  });
});

describe('safe output', () => {
  // A terminal title, a C1 control sequence, a line break and a right-to-left override.
  const nasty = '\u001b]0;x\u0007\u009b2J\n\u202e.md';

  it('escapes control characters in file names and in quoted document text', async () => {
    const read = from({ [nasty]: BROKEN, 'quotes.md': '```calc\nx = \u001b\u009b\u202e1\n```' });
    const text = await check([nasty, 'quotes.md'], read);
    expect(text.code).toBe(1);
    expect(text.output).toContain('\\u001b]0;x\\u0007\\u009b2J\\u000a\\u202e.md: 5: 14: error: ');
    expect(text.output).toMatch(/\nquotes\.md: 2: 5: error: .*\\u001b/);
    expect(text.output.replaceAll('\n', '')).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u);

    const json = await check([nasty, 'quotes.md', '--json'], read);
    expect(json.output).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u);
    expect(JSON.parse(json.output)[0].file).toBe(nasty);
  });

  it('says nothing about why a document could not be read', async () => {
    expect(await check(['gone.md'], from({}))).toEqual({ code: 2, output: 'Cannot read Markdown input.' });
  });
});

describe('reading files', () => {
  let dir = '';
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'activemd-')); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('ignores a byte order mark (#674)', async () => {
    const file = join(dir, 'mark.md');
    writeFileSync(file, '\uFEFF:value[1 + 2]\n');
    expect(await check([file])).toEqual({ code: 0, output: 'OK' });
    writeFileSync(file, '\uFEFF:value[y]\n');
    expect(await check([file])).toEqual({ code: 1, output: '1: 1: error: unknown name "y"' });
  });

  it('refuses a document over the size limit and accepts one at the limit', async () => {
    const file = join(dir, 'large.md');
    const text = 'é'.repeat(MAX_BYTES / 2);
    writeFileSync(file, text);
    expect(await readInput(file) === text).toBe(true);
    writeFileSync(file, text + 'x');
    expect(await check([file])).toEqual({ code: 2, output: 'Markdown input is larger than 1 MiB.' });
    expect(JSON.parse((await check([file, '--json'])).output)).toEqual({ error: 'Markdown input is larger than 1 MiB.' });
  });

  it('reports a folder and a missing file as unreadable', async () => {
    for (const file of [dir, join(dir, 'none.md')]) {
      expect(await check([file])).toEqual({ code: 2, output: 'Cannot read Markdown input.' });
    }
  });
});
