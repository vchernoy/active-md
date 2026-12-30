import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from '../src/check.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const bin = join(root, 'packages/cli/bin/activemd.js');
const GOOD = '```calc\nx = 3\n```\n\nValue :value[x]';
const BROKEN = GOOD.replace('[x]', '[y]');
// Pathological nested-image document (#678) that exceeds seconds synchronously.
const SLOW = '!['.repeat(6000) + 'x' + '](b)'.repeat(6000);

describe('--timeout worker execution (#702)', () => {
  it('rejects invalid, missing, duplicate, and misplaced --timeout values with exit 2', async () => {
    const read = () => { throw new Error('should not read'); };
    for (const args of [
      ['check', '--timeout'],
      ['check', '--timeout', '0', 'a.md'],
      ['check', '--timeout', '-5', 'a.md'],
      ['check', '--timeout', '1.5', 'a.md'],
      ['check', '--timeout', 'abc', 'a.md'],
      ['check', '--timeout', '600001', 'a.md'],
      ['check', '--timeout', '100', '--timeout', '200', 'a.md'],
      ['check', '--timeout', '--json', 'a.md'],
      ['check', '--scenarios', '--timeout', '500', 'a.md'],
      ['check', '--modules', '--timeout', '500', 'a.md'],
    ]) {
      const result = await run(args, read);
      expect(result.code, args.join(' ')).toBe(2);
      const message = args.includes('--json') ? (JSON.parse(result.output) as { error: string }).error : result.output;
      expect(message).toMatch(/^Usage: activemd check /);
    }
  });

  it('matches synchronous results for valid and invalid documents in standard mode', async () => {
    const syncGood = await run(['check', '--json', '-'], () => GOOD);
    const workerGood = await run(['check', '--timeout', '5000', '--json', '-'], () => GOOD);
    expect(workerGood).toEqual(syncGood);

    const syncBad = await run(['check', '--json', '-'], () => BROKEN);
    const workerBad = await run(['check', '--timeout', '5000', '--json', '-'], () => BROKEN);
    expect(workerBad).toEqual(syncBad);
  });

  it('terminates a pathological document (#678) on deadline and continues checking the next file', async () => {
    const docs: Record<string, string> = { 'slow.md': SLOW, 'good.md': GOOD };
    const start = Date.now();
    const result = await run(['check', '--timeout', '300', '--json', 'slow.md', 'good.md'], file => docs[file]!);
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(5000);
    expect(result.code).toBe(1);
    const parsed = JSON.parse(result.output) as { file: string; messages: { severity: string; message: string }[] }[];
    expect(parsed).toEqual([
      { file: 'slow.md', messages: [{ severity: 'error', message: 'Check timed out after 300 ms.' }] },
      { file: 'good.md', messages: [] },
    ]);
  });

  it('supports --modules and --scenarios with --timeout and skips scenarios on timeout', async () => {
    const modules = JSON.stringify({
      version: 1,
      modules: [{ name: 'm', kind: 'calc', source: 'fn inc(v) v + 1\nexport { inc }' }],
    });
    const scenarios = JSON.stringify({
      version: 1,
      scenarios: [{ name: 's1', set: { x: 4 }, expect: { y: 5 } }],
    });
    const modDoc = '```calc\ninput x = 1\ny = m.inc(x)\n```\n\n:value[y]';
    const files: Record<string, string> = {
      'm.json': modules,
      's.json': scenarios,
      'doc.md': modDoc,
      'slow.md': SLOW,
    };
    const ok = await run(
      ['check', '--timeout', '5000', '--modules', 'm.json', '--scenarios', 's.json', '--json', 'doc.md'],
      file => files[file]!,
    );
    expect(ok.code).toBe(0);
    expect(JSON.parse(ok.output)).toEqual({
      messages: [],
      scenarios: [{ name: 's1', status: 'passed', problems: [] }],
    });

    const timedOut = await run(
      ['check', '--timeout', '300', '--modules', 'm.json', '--scenarios', 's.json', '--json', 'slow.md'],
      file => files[file]!,
    );
    expect(timedOut.code).toBe(1);
    expect(JSON.parse(timedOut.output)).toEqual({
      messages: [{ severity: 'error', message: 'Check timed out after 300 ms.' }],
      scenarios: [{ name: 's1', status: 'skipped', problems: [] }],
    });
  });

  it('runs the built activemd CLI binary with --timeout', () => {
    const dir = mkdtempSync(join(tmpdir(), 'activemd-timeout-'));
    try {
      const file = join(dir, 'ok.md');
      writeFileSync(file, GOOD);
      const out = execFileSync(process.execPath, [bin, 'check', '--timeout', '5000', file], { encoding: 'utf8' });
      expect(out.trim()).toBe('OK');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
