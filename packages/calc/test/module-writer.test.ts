import { expect, it } from 'vitest';
import { createModuleWriter } from '../src/module-writer.js';
import { InvalidModule } from '../src/plain-data.js';

const TOO_LONG = 'modules exceed the Calc source limit';
const NO_NAME = 'expected a Calc identifier within the source limit';

it('gives the text of one module at a time, within one limit for all', () => {
  const out = createModuleWriter(6);
  out.write('ab');
  out.write('c');
  expect(out.take()).toBe('abc');
  expect(out.take()).toBe('');
  out.write('def');
  out.write('');
  expect(() => out.write('g')).toThrow(new InvalidModule(TOO_LONG));
  expect(out.take()).toBe('def');
});

it('gives a name back, and refuses any other key', () => {
  const out = createModuleWriter(100);
  expect(out.checkName('цена_1')).toBe('цена_1');
  for (const key of ['', 'a b', 'a {', '1', 'a\n', 1, null, undefined, Symbol('a'), ['a'], new String('a')]) expect(() => out.checkName(key)).toThrow(new InvalidModule(NO_NAME));
  expect(out.take()).toBe('');
});

it('refuses a name that is longer than what is left', () => {
  const out = createModuleWriter(4);
  expect(out.checkName('abcd')).toBe('abcd');
  out.write('a');
  expect(out.checkName('abc')).toBe('abc');
  expect(() => out.checkName('abcd')).toThrow(NO_NAME);
});
