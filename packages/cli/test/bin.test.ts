import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
// The command runs the built packages. CI builds them before the tests; a fresh checkout may not have them.
const built = ['../dist/check.js', '../../remark/dist/index.js', '../../calc/dist/index.js'].every(file => existsSync(path(file)));

describe.skipIf(!built)('the installed command', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'activemd-'));
    symlinkSync(path('../bin/activemd.js'), join(dir, 'activemd')); // as npm links a command
    writeFileSync(join(dir, 'good.md'), '```calc\nx = 3\n```\n\n:value[x]');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const activemd = (args: string[], input = '') => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(dir, 'activemd'), ...args], { cwd: dir, input, encoding: 'utf8' });
    return { status, stdout, stderr };
  };

  it('runs through a symlink from another folder, on files and stdin', () => {
    expect(activemd(['check', 'good.md'])).toEqual({ status: 0, stdout: 'OK\n', stderr: '' });
    expect(activemd(['check', 'good.md', '-', '--json'], ':value[y]')).toEqual({
      status: 1,
      stdout: '[{"file":"good.md","messages":[]},{"file":"-","messages":[{"message":"unknown name \\"y\\"","line":1,"column":1,"severity":"error"}]}]\n',
      stderr: '',
    });
    expect(activemd([])).toEqual({ status: 2, stdout: expect.stringMatching(/^Usage: /), stderr: '' });
  }, 30_000);

  it('runs typed scenarios via the installed command on a named file and stdin', () => {
    const source = '\x60\x60\x60calc\ninput rate = 5 in 0..30\ninput principal = 12000\ninput label = "a"\nr = rate / 1200\npayment = if r == 0 then principal/12 else principal*r/(1-(1+r)^(-12))\n\x60\x60\x60';
    writeFileSync(join(dir, 'loan.md'), source);
    const scenarios = [
      {name:'zero rate',set:{rate:0},expect:{payment:1000}},
      {name:'rate limit',set:{rate:31},rejects:['rate']},
      {name:'reference',set:{rate:12},expect:{payment:1066.18546},tolerance:0.0001},
    ];
    writeFileSync(join(dir,'loan.scenarios.json'),JSON.stringify({version:1,scenarios}));
    const args = ['check','--scenarios','loan.scenarios.json'];
    expect(activemd([...args,'loan.md'])).toEqual({ status:0,stdout:'OK\nScenario zero rate: PASSED\nScenario rate limit: PASSED\nScenario reference: PASSED\n',stderr:'' });
    const json = activemd([...args,'-','--json'],source);
    expect(json.status).toBe(0);
    expect(json.stderr).toBe('');
    expect(JSON.parse(json.stdout)).toEqual({messages:[],scenarios:scenarios.map(({name})=>({name,status:'passed',problems:[]}))});
    writeFileSync(join(dir,'loan.scenarios.json'),JSON.stringify({version:1,scenarios:[{name:'wrong type',set:{rate:'31'},rejects:['rate']}]}));
    const fail = activemd([...args,'loan.md','--json']);
    expect(fail.status).toBe(1);
    expect(fail.stdout).not.toContain('31');
    expect(JSON.parse(fail.stdout).scenarios[0].status).toBe('failed');
    // A lossy decoder would silently substitute U+FFFD and the typed case would pass.
    writeFileSync(join(dir,'loan.scenarios.json'),Buffer.concat([
      Buffer.from('{"version":1,"scenarios":[{"name":"bad encoding","set":{"label":"'),
      Buffer.from([0xff]),
      Buffer.from('"},"expect":{"label":"\ufffd"}}]}'),
    ]));
    expect(activemd([...args,'loan.md','--json'])).toEqual({status:2,stdout:'{"error":"Scenario input is not valid UTF-8."}\n',stderr:''});
    // Legacy Markdown input retains its existing replacement-decoding behavior.
    writeFileSync(join(dir,'bad-byte.md'), Buffer.from([0xff]));
    expect(activemd(['check','bad-byte.md'])).toEqual({status:0,stdout:'OK\n',stderr:''});
    writeFileSync(join(dir,'loan.scenarios.json'),' '.repeat(1024*1024+1));
    expect(activemd([...args,'loan.md','--json'])).toEqual({status:2,stdout:'{"error":"Scenario input is larger than 1 MiB."}\n',stderr:''});
  }, 30_000);

  it('uses only a named inline module file with real executable scenarios and strict UTF-8', () => {
    const markdown = '\x60\x60\x60calc\ninput amount = 4 in 0..10\nx = finance.scale(amount)\nlabel = data.label\n\x60\x60\x60\n:value[x]';
    const registry = { version: 1, modules: [
      { name: 'data', kind: 'value', value: { factor: 3, label: '\ufffd' } },
      { name: 'finance', kind: 'calc', source: 'import data\nfn scale(x) x * data.factor\nexport {scale}' },
    ] };
    writeFileSync(join(dir, 'registry.json'), JSON.stringify(registry));
    writeFileSync(join(dir, 'module.md'), markdown);
    writeFileSync(join(dir, 'module.scenarios.json'), JSON.stringify({ version: 1, scenarios: [
      { name: 'module result', set: { amount: 5 }, expect: { x: 15, label: '\ufffd' } },
      { name: 'domain', set: { amount: 11 }, rejects: ['amount'] },
      { name: 'default', set: {}, expect: { x: 12 } },
    ] }));
    const args = ['check', '--modules', 'registry.json'];
    expect(activemd([...args, 'module.md', '--json'])).toEqual({ status: 0, stdout: '{"messages":[]}\n', stderr: '' });
    const result = activemd([...args, '--scenarios', 'module.scenarios.json', '-', '--strict', '--json'], markdown);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({ messages: [], scenarios: ['module result', 'domain', 'default'].map(name => (
      { name, status: 'passed', problems: [] })) });
    expect(activemd(['check', 'module.md']).status).toBe(1);
    // A real invalid byte must not silently become a valid U+FFFD data value.
    writeFileSync(join(dir, 'registry.json'), Buffer.concat([
      Buffer.from('{"version":1,"modules":[{"name":"data","kind":"value","value":{"label":"'), Buffer.from([0xff]), Buffer.from('"}}]}'),
    ]));
    expect(activemd([...args, 'module.md', '--json'])).toEqual({ status: 2, stdout: '{"error":"Module input is not valid UTF-8."}\n', stderr: '' });
    writeFileSync(join(dir, 'registry.json'), ' '.repeat(1024 * 1024 + 1));
    expect(activemd([...args, 'module.md', '--json'])).toEqual({ status: 2, stdout: '{"error":"Module input is larger than 1 MiB."}\n', stderr: '' });
    writeFileSync(join(dir, 'registry.json'), JSON.stringify({ version: 1, modules: [{ name: 'x', kind: 'calc', path: 'good.md' }] }));
    const bad = activemd([...args, 'module.md', '--json']);
    expect(bad.status).toBe(2);
    expect(bad.stdout).not.toContain('good.md');
  }, 30_000);

  it('withholds all module-enabled renderer diagnostic text, even at document call sites', () => {
    const canary = 987654321.12345;
    writeFileSync(join(dir, 'private-registry.json'), JSON.stringify({ version: 1, modules: [
      { name: 'data', kind: 'value', value: { factor: canary } },
    ] }));
    const warning = [
      '```calc', 'input amount = 1 in [1, data.factor]', '```', '',
      ':::radio[Choice]{input=amount}', '::option[One]{value=1}', ':::',
    ].join('\n');
    const error = [
      '```calc', 'input amount = 1 in [1,2]', '```', '',
      ':::radio[Choice]{input=amount}', '::option[One]{value=1}', '::option[Extra]{value=data.factor}', ':::',
    ].join('\n');
    const args = ['check', '--modules', 'private-registry.json', '-'];
    const diagnostic = (severity: string, line = 5) => ({
      severity, message: 'Diagnostic details withheld for module-enabled check.', line, column: 1,
    });
    for (const [text, severity, code, line] of [[warning, 'warning', 0, 5], [error, 'error', 1, 7]] as const) {
      expect(text).not.toContain(String(canary));
      const actual = activemd([...args, '--json'], text);
      expect(actual.status).toBe(code);
      expect(actual.stderr).toBe('');
      expect(JSON.parse(actual.stdout)).toEqual({ messages: [diagnostic(severity, line)] });
      expect(actual.stdout).not.toContain(String(canary));
      const plain = activemd(args, text);
      expect(plain.status).toBe(code);
      expect(plain.stderr).toBe('');
      expect(plain.stdout).toBe(line + ': 1: ' + severity + ': Diagnostic details withheld for module-enabled check.\n');
      const strict = activemd([...args, '--strict', '--json'], text);
      expect(strict.status).toBe(1);
      expect(strict.stdout).toBe(actual.stdout);
      expect(strict.stderr).toBe('');
    }
    writeFileSync(join(dir, 'private.scenarios.json'), JSON.stringify({ version: 1, scenarios: [
      { name: 'default', set: {}, expect: { amount: 1 } },
    ] }));
    const withScenarios = [...args, '--scenarios', 'private.scenarios.json', '--json'];
    const nonStrict = activemd(withScenarios, warning);
    expect(nonStrict.status).toBe(0);
    expect(nonStrict.stderr).toBe('');
    expect(JSON.parse(nonStrict.stdout)).toEqual({ messages: [diagnostic('warning')], scenarios: [
      { name: 'default', status: 'passed', problems: [] },
    ] });
    const skipped = activemd([...withScenarios, '--strict'], warning);
    expect(skipped.status).toBe(1);
    expect(skipped.stderr).toBe('');
    expect(JSON.parse(skipped.stdout)).toEqual({ messages: [diagnostic('warning')], scenarios: [
      { name: 'default', status: 'skipped', problems: [] },
    ] });
    const invalid = activemd(withScenarios, error);
    expect(invalid.status).toBe(1);
    expect(invalid.stderr).toBe('');
    expect(JSON.parse(invalid.stdout)).toEqual({ messages: [diagnostic('error', 7)], scenarios: [
      { name: 'default', status: 'skipped', problems: [] },
    ] });
    // With no module file the original author-facing diagnostics are retained.
    const ordinary = warning.replace('data.factor', String(canary));
    const legacy = activemd(['check', '-', '--json'], ordinary);
    expect(legacy.status).toBe(0);
    expect(legacy.stdout).toContain(String(canary));
    const oldScenario = activemd(['check', '--scenarios', 'private.scenarios.json', '-', '--json'], ordinary);
    expect(oldScenario.status).toBe(0);
    expect(oldScenario.stdout).toContain(String(canary));
  }, 30_000);

  it('refuses a folder on stdin instead of checking nothing', () => {
    const folder = openSync(dir, 'r');
    try {
      const { status, stdout } = spawnSync(process.execPath, [join(dir, 'activemd'), 'check', '-'], { stdio: [folder, 'pipe', 'pipe'], encoding: 'utf8' });
      expect({ status, stdout }).toEqual({ status: 2, stdout: 'Cannot read Markdown input.\n' });
    } finally { closeSync(folder); }
  }, 30_000);

  it('waits for a slow writer on stdin', async () => {
    const child = spawn(process.execPath, [join(dir, 'activemd'), 'check', '-']);
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    setTimeout(() => child.stdin.end(':value[y]'), 1000);
    expect(await new Promise(done => child.on('close', done))).toBe(1);
    expect(output).toBe('1: 1: error: unknown name "y"\n');
  }, 30_000);
});
