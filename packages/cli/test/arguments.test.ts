import { describe, expect, it } from 'vitest';
import { MAX_TIMEOUT_MS, parseArguments } from '../src/arguments.js';
import { MODULE_USAGE, SCENARIO_USAGE, USAGE } from '../src/help.js';

const parse = (line: string) => parseArguments(line ? line.split(' ') : []);
const usage = (text: string) => ({ kind: 'usage', usage: text });

describe('documents', () => {
  it('reads the files in their order, among the options', () => {
    expect(parse('check b.md --strict - --timeout 250 a.md --json')).toEqual({ kind: 'documents', files: ['b.md', '-', 'a.md'], strict: true, timeoutMs: 250 });
    expect(parse('check a.md a.md')).toEqual({ kind: 'documents', files: ['a.md', 'a.md'], strict: false, timeoutMs: undefined });
  });

  it('refuses a call that does not fit', () => {
    for (const line of ['', 'check', 'a.md', 'lint a.md', 'check --strict', 'check --strict --strict a.md', 'check --json a.md --json', 'check -x a.md', 'check - a.md -', '--timeout 5 check a.md'])
      expect(parse(line), line).toEqual(usage(USAGE));
    expect(parseArguments(['check', 'a.md', ''])).toEqual(usage(USAGE));
  });

  it('takes one whole number of milliseconds after --timeout', () => {
    expect(parse(`check --timeout ${MAX_TIMEOUT_MS} a.md`)).toMatchObject({ timeoutMs: MAX_TIMEOUT_MS });
    for (const value of ['0', '-5', '1.5', '1e3', '0x10', '007', String(MAX_TIMEOUT_MS + 1), 'a.md', '--json'])
      expect(parse(`check --timeout ${value} a.md`), value).toEqual(usage(USAGE));
    expect(parse('check a.md --timeout')).toEqual(usage(USAGE));
    expect(parse('check --timeout 5 --timeout 5 a.md')).toEqual(usage(USAGE));
  });
});

describe('one document with files', () => {
  it('reads the files of both options anywhere in the line', () => {
    const request = { kind: 'explicit', file: '-', scenarioFile: 's.json', moduleFile: 'm.json', strict: true, timeoutMs: 9 };
    expect(parse('check --scenarios s.json --modules m.json --strict --timeout 9 -')).toEqual(request);
    expect(parse('check - --timeout 9 --modules m.json --json --strict --scenarios s.json')).toEqual(request);
    expect(parse('check a.md --scenarios s.json')).toEqual({ kind: 'explicit', file: 'a.md', scenarioFile: 's.json', moduleFile: undefined, strict: false, timeoutMs: undefined });
    expect(parse('check --modules m.json a.md')).toMatchObject({ scenarioFile: undefined, moduleFile: 'm.json' });
  });

  it('refuses a call that does not fit, with the usage for the options in it', () => {
    for (const line of [
      'check --scenarios', 'check --scenarios s.json', 'check a.md --scenarios', 'check --scenarios - a.md', 'check --scenarios --strict a.md',
      'check --scenarios s.json a.md b.md', 'check --scenarios s.json --scenarios s.json a.md', 'check --scenarios s.json -x a.md',
      'check --scenarios s.json --json --json a.md', 'check --scenarios --timeout 5 a.md', 'check --scenarios s.json --timeout 0 a.md', 'lint --scenarios s.json a.md',
    ]) expect(parse(line), line).toEqual(usage(SCENARIO_USAGE));
    for (const line of ['check --modules', 'check --modules m.json', 'check --modules m.json --modules m.json a.md', 'check --modules --timeout 5 a.md', 'check --scenarios s.json --modules m.json', 'lint --modules m.json a.md'])
      expect(parse(line), line).toEqual(usage(MODULE_USAGE));
    expect(parseArguments(['check', '--scenarios', '', 'a.md'])).toEqual(usage(SCENARIO_USAGE));
    expect(parseArguments(['check', '--scenarios', 's.json', ''])).toEqual(usage(SCENARIO_USAGE));
  });

  it('does not take the file of one option for the file of the other', () => {
    expect(parse('check --modules --scenarios s.json m.json a.md')).toEqual(usage(MODULE_USAGE));
    expect(parse('check --scenarios --modules m.json s.json a.md')).toEqual(usage(MODULE_USAGE));
  });
});

it('answers --help and then --version anywhere in the line, also in a wrong one', () => {
  expect(parse('check --version --bad --help')).toEqual({ kind: 'help' });
  expect(parse('check --modules --version')).toEqual({ kind: 'version' });
});
