import { expect, it } from 'vitest';
import { run, MAX_BYTES } from '../src/check.js';
import { parseModules } from '../src/modules.js';

const registry = JSON.stringify({ version: 1, modules: [
  { name: 'rates', kind: 'value', value: { factor: 2, label: 'file:///not-a-file' } },
  { name: 'finance', kind: 'calc', source: 'import rates\nfn scale(x) x * rates.factor\nexport {scale}' },
] });
const doc = '```calc\ninput amount = 10 in 0..100\nresult = finance.scale(amount)\nlabel = rates.label\nmaybe = if amount > 0 then result else none\n```\n:value[result]';
const scenarios = JSON.stringify({ version: 1, scenarios: [
  { name: 'edited', set: { amount: 3 }, expect: { result: 6, label: 'file:///not-a-file' } },
  { name: 'zero', set: { amount: 0 }, expect: { result: 0, maybe: null } },
  { name: 'domain', set: { amount: 101 }, rejects: ['amount'] },
  { name: 'defaults', set: {}, expect: { result: 20 } },
] });
const input = (modules = registry, markdown = doc, cases = scenarios) => (file: string) => {
  if (file === 'registry.json') return modules;
  if (file === 'cases.json') return cases;
  if (file === '-') return markdown;
  throw Error('unexpected read');
};
const check = (modules = registry, extra: string[] = [], markdown = doc, cases = scenarios) =>
  run(['check', '--modules', 'registry.json', '-', '--json', ...extra], input(modules, markdown, cases));
const make = (modules: unknown) => JSON.stringify({ version: 1, modules });

it('checks one original document with ordered data and Calc modules, with or without scenarios', async () => {
  const read: string[] = [];
  const checked = await run(['check', '--scenarios', 'cases.json', '--modules', 'registry.json', '-', '--strict', '--json'], file => {
    read.push(file);
    return input()(file);
  });
  expect(read).toEqual(['cases.json', 'registry.json', '-']);
  expect(checked.code).toBe(0);
  expect(JSON.parse(checked.output)).toEqual({ messages: [], scenarios: ['edited', 'zero', 'domain', 'defaults'].map(name => ({
    name, status: 'passed', problems: [],
  })) });
  expect(await check()).toEqual({ code: 0, output: '{"messages":[]}' });
  expect(await run(['check', '-', '--json'], () => doc)).toMatchObject({ code: 1 }); // no ambient module registry
  const fail = await check(registry, ['--scenarios', 'cases.json'], doc, scenarios.replace('"result":6', '"result":7'));
  expect(fail.code).toBe(1);
  expect(JSON.parse(fail.output).scenarios.map((c: { status: string }) => c.status))
    .toEqual(['failed', 'passed', 'passed', 'passed']);
});

it('keeps special names as own JSON properties without changing the host prototype', async () => {
  const special = '{"version":1,"modules":[{"name":"__proto__","kind":"value","value":{"__proto__":4,"constructor":3,"prototype":2}}]}';
  const module = parseModules(special);
  expect(module).not.toBeTypeOf('string');
  expect((await check(special, ['--scenarios', 'cases.json'],
    '```calc\nx = __proto__.__proto__ + __proto__.constructor + __proto__.prototype\n```\n:value[x]',
    '{"version":1,"scenarios":[{"name":"special","set":{},"expect":{"x":9}}]}')).code).toBe(0);
  expect(Object.getPrototypeOf({})).toBe(Object.prototype);
});

it('refuses malformed, duplicate-decoded, over-limit and unknown registry schemas before any document read', async () => {
  for (const bad of [
    '',
    '{"version":1,"modules": [}',
    '{"version":1,"ver\\u0073ion":1,"modules":[]}',
    '{"version":1,"modules":[{"name":"x","kind":"value","value":{"a":1,"\\u0061":2}}]}',
    '{"version":2,"modules":[]}',
    make([]),
    make(Array.from({ length: 65 }, (_, i) => ({ name: 'm' + i, kind: 'value', value: { x: 1 } }))),
    make([{ name: 'secret-name', kind: 'calc', path: '/private/file.calc' }]),
    make([{ name: 'secret-name', kind: 'calc', source: 'x=1', url: 'https://example.invalid/private' }]),
    make([{ name: 'x', kind: 'value', value: { items: [true] } }]),
    make([{ name: 'x', kind: 'value', value: { items: [1e309] } }]).replace('null', '1e309'),
    make([{ name: 'x', kind: 'value', value: { a: JSON.parse('['.repeat(40) + '1' + ']'.repeat(40)) } }]),
    make([{ name: 'x', kind: 'value', value: { a: Array(100_001).fill(0) } }]),
    make([{ name: 'x', kind: 'calc', source: 'a'.repeat(256 * 1024 + 1) }]),
    ' '.repeat(MAX_BYTES + 1),
    make([{ name: 'x', kind: 'calc', source: 'x=1' }, { name: 'x', kind: 'value', value: { a: 1 } }]),
  ]) {
    const read: string[] = [];
    const result = await run(['check', '--modules', 'registry.json', '-', '--json'], file => {
      read.push(file); return bad;
    });
    expect(result.code).toBe(2);
    expect(JSON.parse(result.output)).toHaveProperty('error');
    expect(result.output).not.toMatch(/private|secret-name/);
    expect(read).toEqual(['registry.json']);
  }
});

it('rejects semantically invalid registries as a whole without raw diagnostics', async () => {
  for (const bad of [
    make([{ name: 'x', kind: 'calc', source: 'import missing\na = missing.v\nexport {a}' }]),
    make([{ name: 'a', kind: 'calc', source: 'import b\nx=b.x\nexport {x}' },
      { name: 'b', kind: 'calc', source: 'import a\nx=a.x\nexport {x}' }]),
    make([{ name: 'finance', kind: 'calc', source: 'import rates\nx=rates.factor\nexport {x}' },
      { name: 'rates', kind: 'value', value: { factor: 2 } }]),
    make([{ name: 'wrong-name', kind: 'value', value: { x: 1 } }]),
    make([{ name: 'x', kind: 'calc', source: '}\nprivateSecret=1\nmodule y {\nexport {privateSecret}' }]),
    make([{ name: 'x', kind: 'calc', source: 'x = privateSecret\nexport {x}' }]),
    make([{ name: 'x', kind: 'calc', source: '// too long\n' + ' '.repeat(65536) }]),
    make([{ name: 'x', kind: 'value', value: {} }]),
    make([{ name: 'x', kind: 'value', value: { a: [] } }]),
    make([{ name: 'x', kind: 'value', value: { a: null } }]),
    make([{ name: 'x', kind: 'value', value: { a: [1, 'two'] } }]),
  ]) expect(await check(bad)).toEqual({ code: 2, output: '{"error":"Cannot prepare module snapshot."}' });
});

it('retains one-document argument rules, generic registry IO errors, and strict document diagnostics', async () => {
  for (const args of [
    ['--modules'], ['--modules', '-', '-'], ['--modules', 'registry.json', '-', 'other.md'],
    ['--modules', 'registry.json', '--modules', 'other.json', '-'],
    ['--modules', '--scenarios', 'cases.json', '-'],
    ['--modules', 'registry.json', '--scenarios', '-'],
    ['--modules', 'registry.json', '--strict', '--strict', '-'],
  ]) {
    const read = () => { throw Error('do not read'); };
    expect(await run(['check', ...args, '--json'], read)).toMatchObject({ code: 2, output: expect.stringContaining('Usage: activemd check') });
  }
  expect(await run(['check', '--modules', '/abs/private.json', '-', '--json'], () => { throw Error('private'); }))
    .toEqual({ code: 2, output: '{"error":"Cannot read module input."}' });
  const warning = await check(registry, [], doc + '\n\n:::::');
  const strict = await check(registry, ['--strict'], doc + '\n\n:::::');
  expect(warning.code).toBe(0);
  expect(strict).toEqual({ code: 1, output: warning.output });
  const broken = await check(registry, ['--scenarios', 'cases.json'], doc + '\n\n:value[unknown]');
  expect(broken.code).toBe(1);
  expect(JSON.parse(broken.output).scenarios.every((s: { status: string }) => s.status === 'skipped')).toBe(true);
  expect(JSON.parse(broken.output).messages.some((m: { severity: string; line?: number }) => m.severity === 'error' && m.line != null)).toBe(true);
});

it('applies the existing combined Calc source cap rather than allowing modules to bypass it', async () => {
  const half = 'a'.repeat(40_000);
  const module = make([{ name: 'large', kind: 'calc', source: 'x=1\nexport {x}\n// ' + half }]);
  const largeDoc = '\x60\x60\x60calc\nx=large.x\n// ' + half + '\n\x60\x60\x60';
  // Both halves are within the Calc source limit individually; their combined source is not.
  expect((await check(module, [], '\x60\x60\x60calc\nx=large.x\n\x60\x60\x60')).code).toBe(0);
  const result = await check(module, [], largeDoc);
  expect(result.code).toBe(1);
  expect(JSON.parse(result.output).messages.some((m: { severity: string }) => m.severity === 'error')).toBe(true);
  expect(result.output.length).toBeLessThan(1000);
});
