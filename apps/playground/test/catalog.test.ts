import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { DEFAULT_EXAMPLE, defaultExample, EXAMPLES, findExample } from '../src/examples';

const folder = new URL('../../../examples/', import.meta.url);
const files = readdirSync(folder).filter(name => name.endsWith('.md') && name !== 'README.md').map(name => name.slice(0, -3));

it('offers every file in examples/, the default first, with unique labels from the index', () => {
  expect(EXAMPLES.map(e => e.id).sort()).toEqual([...files].sort());
  expect(EXAMPLES[0]).toBe(defaultExample);
  expect(defaultExample.id).toBe(DEFAULT_EXAMPLE);
  expect(new Set(EXAMPLES.map(e => e.label)).size).toBe(EXAMPLES.length);
  for (const { id, text } of EXAMPLES) expect(text).toBe(readFileSync(new URL(`${id}.md`, folder), 'utf8'));
  expect(findExample('api-throughput')?.label).toBe('API throughput and rate limits');
});

it('resolves earlier names and nothing outside the bundle', () => {
  expect(findExample('sample')).toBe(defaultExample);
  expect(findExample('api-rate-limit')?.id).toBe('api-throughput');
  expect(findExample('queue-recovery')?.id).toBe('queue-recovery');
  for (const name of [null, '', 'unknown', 'README', '../README', 'constructor', '__proto__', 'hasOwnProperty']) expect(findExample(name)).toBeUndefined();
});
