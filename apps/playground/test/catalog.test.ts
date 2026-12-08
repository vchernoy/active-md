import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { DEFAULT_EXAMPLE, defaultExample, EXAMPLES, findExample } from '../src/examples';

const folder = new URL('../../../examples/', import.meta.url);
const files = readdirSync(folder).filter(name => name.endsWith('.md') && name !== 'README.md').map(name => name.slice(0, -3));

it('offers every file in examples/, in index order and groups, with unique labels from the index', () => {
  expect(EXAMPLES.map(e => e.id).sort()).toEqual([...files].sort());
  expect(defaultExample.id).toBe(DEFAULT_EXAMPLE);
  expect(EXAMPLES.slice(0, 3).map(e => e.id)).toEqual(['api-throughput', 'queue-recovery', 'monitor']);
  // Groups follow the index headings, each one contiguous, and every example is listed under one.
  const groups = EXAMPLES.map(e => e.group).filter((g, i, all) => g !== all[i - 1]);
  expect(groups).toEqual(['Tech', 'Finance', 'Math and science', 'Toy examples', 'Controls and syntax']);
  expect(findExample('loan-flow')?.group).toBe('Finance');
  expect(new Set(EXAMPLES.map(e => e.label)).size).toBe(EXAMPLES.length);
  for (const { id, text } of EXAMPLES) expect(text).toBe(readFileSync(new URL(`${id}.md`, folder), 'utf8'));
  expect(findExample('api-throughput')?.label).toBe('How long will it take to fetch 1 million records?');
});

it('resolves earlier names and nothing outside the bundle', () => {
  expect(findExample('sample')).toBe(defaultExample);
  expect(findExample('api-rate-limit')?.id).toBe('api-throughput');
  expect(findExample('queue-recovery')?.id).toBe('queue-recovery');
  for (const name of [null, '', 'unknown', 'README', '../README', 'constructor', '__proto__', 'hasOwnProperty']) expect(findExample(name)).toBeUndefined();
});
