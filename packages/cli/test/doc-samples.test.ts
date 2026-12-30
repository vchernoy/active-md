import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// CI builds the packages before tests; exercise the real command, not the renderer API.
it('checks every full CALC.md document sample through the CLI (#773)', () => {
  const markdown = readFileSync(new URL('../../../docs/CALC.md', import.meta.url), 'utf8');
  const samples = [...markdown.matchAll(/^````markdown\r?\n([\s\S]*?)^````\r?$/gm)];
  expect(samples.length).toBeGreaterThanOrEqual(20);
  const dir = mkdtempSync(join(tmpdir(), 'activemd-calc-docs-'));
  try {
    const files = samples.map((sample, index) => {
      const line = markdown.slice(0, sample.index).split('\n').length;
      const name = `sample-${index + 1}-line-${line}.md`;
      writeFileSync(join(dir, name), sample[1]!);
      return name;
    });
    const command = fileURLToPath(new URL('../bin/activemd.js', import.meta.url));
    const result = spawnSync(process.execPath, [command, 'check', '--json', ...files], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(result.stderr).toBe('');
    const reports = JSON.parse(result.stdout) as Array<{
      file: string; error?: string; messages: Array<{ severity: string }>;
    }>;
    expect(reports.map(report => report.file)).toEqual(files);
    for (const report of reports) {
      expect(report.error, report.file).toBeUndefined();
      // One tutorial deliberately demonstrates a warning; errors must never pass.
      expect(report.messages.filter(message => message.severity === 'error'), report.file).toEqual([]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
