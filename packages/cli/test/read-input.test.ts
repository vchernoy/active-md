import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { MAX_BYTES, readInput, readJson, readMarkdown, withinLimit } from '../src/read-input.js';

let dir = '';
const file = (name: string, data?: string | Buffer): string => {
  if (data !== undefined) writeFileSync(join(dir, name), data);
  return join(dir, name);
};
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'activemd-read-')); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it('replaces invalid bytes in Markdown, and refuses them in JSON', async () => {
  const bytes = file('bytes', Buffer.from([0x61, 0xff]));
  expect(await readMarkdown(bytes, readInput)).toEqual({ source: 'a\ufffd' });
  expect(await readJson(bytes, 'Scenario', readInput)).toEqual({ error: 'Scenario input is not valid UTF-8.' });
  expect(await readJson(bytes, 'Module', readInput)).toEqual({ error: 'Module input is not valid UTF-8.' });
});

it('keeps the byte order mark of a JSON file, for the parser to refuse', async () => {
  const marked = file('marked', '\ufeff{}');
  expect(await readJson(marked, 'Module', readInput)).toEqual({ source: '\ufeff{}' });
});

it('reads up to the limit, in bytes', async () => {
  const full = file('full', 'é'.repeat(MAX_BYTES / 2)), over = file('over', 'é'.repeat(MAX_BYTES / 2) + 'x');
  expect(await readJson(full, 'Module', readInput)).toHaveProperty('source');
  expect(await readMarkdown(full, readInput)).toHaveProperty('source');
  expect(await readJson(over, 'Module', readInput)).toEqual({ error: 'Module input is larger than 1 MiB.' });
  expect(await readMarkdown(over, readInput)).toEqual({ error: 'Markdown input is larger than 1 MiB.' });
});

it('holds the text of another reader to the limit, for JSON at once and for Markdown on demand', async () => {
  const long = 'é'.repeat(MAX_BYTES / 2) + 'x';
  expect(await readJson('s', 'Scenario', () => long)).toEqual({ error: 'Scenario input is larger than 1 MiB.' });
  expect(await readMarkdown('d', async () => long)).toEqual({ source: long });
  expect(withinLimit(long, 'Markdown')).toEqual({ error: 'Markdown input is larger than 1 MiB.' });
  expect(withinLimit(long.slice(0, -1), 'Markdown')).toEqual({ source: long.slice(0, -1) });
});

it('says nothing about an input that cannot be read', async () => {
  for (const missing of [file('none'), dir]) {
    expect(await readMarkdown(missing, readInput)).toEqual({ error: 'Cannot read Markdown input.' });
    expect(await readJson(missing, 'Scenario', readInput)).toEqual({ error: 'Cannot read scenario input.' });
  }
  const broken = () => { throw new Error('secret'); };
  expect(await readMarkdown('d', broken)).toEqual({ error: 'Cannot read Markdown input.' });
  expect(await readJson('m', 'Module', broken)).toEqual({ error: 'Cannot read module input.' });
});
