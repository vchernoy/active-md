import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));
vi.mock('node:fs', async original => {
  const fs = await original();
  return { ...fs, readFileSync: vi.fn((path, ...args) => path === 'packages/runtime/dist/render-worker.js'
    ? '/*! Includes third-party code */' : fs.readFileSync(path, ...args)) };
});

// Published consumer entry points, independent of whether this checkout has been built.
const files = {
  'packages/calc': ['dist/index.js', 'dist/index.d.ts'],
  'packages/remark': ['dist/index.js', 'dist/index.d.ts', 'dist/highlight.js', 'dist/highlight.d.ts'],
  'packages/runtime': ['dist/index.js', 'dist/index.d.ts', 'style.css', 'sketch.css', 'styles.css',
    'dist/highlight.js', 'dist/highlight.d.ts', 'dist/highlight-worker.js', 'dist/highlight-worker.d.ts',
    'dist/highlight-protocol.js', 'dist/highlight-protocol.d.ts', 'dist/render.js', 'dist/render.d.ts',
    'dist/render-worker.js', 'dist/render-worker.d.ts', 'dist/render-protocol.js', 'dist/render-protocol.d.ts',
    'dist/render-worker-notices.txt', 'highlight.css', 'highlight-notices.txt', 'css.d.ts'],
  'packages/cli': ['dist/check.js', 'dist/arguments.js', 'dist/help.js', 'dist/read-input.js', 'dist/deadline.js', 'dist/run-worker.js', 'dist/report.js',
    'dist/evaluate.js', 'dist/worker.js', 'dist/scenarios.js', 'dist/bounded-json.js', 'dist/modules.js', 'bin/activemd.js'],
};
const argv = process.argv;
afterEach(() => { process.argv = argv; vi.restoreAllMocks(); vi.clearAllMocks(); });

async function check(shape) {
  vi.resetModules();
  process.argv = argv.slice(0, 2);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process, 'exit').mockImplementation(code => { throw new Error(`exit ${code}`); });
  execFileSync.mockImplementation((command, args, { cwd }) => {
    expect(command).toBe('npm');
    expect(args).toEqual(['pack', '--dry-run', '--json', '--ignore-scripts']);
    const pkg = JSON.parse(readFileSync(`${cwd}/package.json`, 'utf8'));
    const packed = { size: 1024, files: [...files[cwd], 'package.json', 'README.md', 'LICENSE'].map(path => ({ path })) };
    return JSON.stringify(shape(packed, pkg.name));
  });
  return import('./check-release.mjs');
}

describe('release checker npm pack JSON compatibility (#762)', () => {
  for (const [name, shape] of [
    ['npm <=11 array', packed => [packed]],
    ['npm 12 scoped-package keyed object', (packed, name) => ({ [name]: packed })],
  ]) it(`accepts ${name} and completes every package check`, async () => {
    await check(shape);
    expect(execFileSync).toHaveBeenCalledTimes(4);
    expect(console.log).toHaveBeenLastCalledWith('\nReady to publish.');
    expect(process.exit).not.toHaveBeenCalled();
  });

  for (const [name, shape] of [
    ['missing package key', () => ({})],
    ['empty array', () => []],
    ['missing files', () => [{}]],
    ['null files', () => [{ files: null }]],
    ['object files', () => [{ files: {} }]],
    ['keyed invalid files', (_, name) => ({ [name]: { files: 'invalid' } })],
  ]) it(`rejects ${name} before announcing readiness`, async () => {
    await expect(check(shape)).rejects.toThrow('Unexpected npm pack JSON for @vchernoy/calc');
    expect(execFileSync).toHaveBeenCalledTimes(1);
    expect(console.log).not.toHaveBeenCalledWith('\nReady to publish.');
  });
});
