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
