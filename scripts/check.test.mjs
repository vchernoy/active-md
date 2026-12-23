import { readFileSync } from 'node:fs';
import '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { check } from './check.mjs';

it('checks the same example from disk and stdin without returning its text or HTML', async () => {
  const file = 'examples/compound-interest.md';
  const result = await check([file, '--json']);
  expect(result).toEqual({ code: 0, output: '{"messages":[]}' });
  const stdin = await check(['--json', '-'], (fd, encoding) => {
    expect(fd).toBe(0);
    return readFileSync(file, encoding);
  });
  expect(stdin).toEqual(result);
});

it('locates a broken binding in prose, then accepts its repair', async () => {
  const source = '```calc\nx = 3\n```\n\nPrivate note :value[y]';
  const result = await check(['-', '--json'], () => source);
  expect(result.code).toBe(1);
  expect(JSON.parse(result.output)).toEqual({ messages: [
    { severity: 'error', message: 'unknown name "y"', line: 5, column: 14 },
  ] });
  expect(await check(['-'], () => source.replace('[y]', '[x]'))).toEqual({ code: 0, output: 'OK' });
});

it('prints located warnings without failing', async () => {
  const result = await check(['-'], () => ':::::');
  expect(result.code).toBe(0);
  expect(result.output).toMatch(/^1: 1: warning: /);
});

it('rejects missing inputs, unknown flags, extra files and read failures with parseable errors', async () => {
  for (const arg of [[], ['--bad'], ['a', 'b'], ['--json', '-'], ['missing-file.md']]) {
    const result = await check(['--json', ...arg]);
    expect(result.code).toBe(2);
    expect(JSON.parse(result.output)).toEqual({ error: expect.any(String) });
  }
});

it('checks the README starter, and names the closest name when its result is misspelled (#613)', async () => {
  const readme = readFileSync('README.md', 'utf8');
  const starter = /smallest useful document[^`]*````markdown\n([\s\S]*?)````/.exec(readme)[1];
  expect(await check(['-'], () => starter)).toEqual({ code: 0, output: 'OK' });
  const shown = /The message gives the line[^`]*```text\n(.*)\n```/.exec(readme)[1];
  expect(await check(['-'], () => starter.replace('[total]', '[totl]'))).toEqual({ code: 1, output: shown });
});
