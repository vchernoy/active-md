import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, it } from 'vitest';
import { BUILTINS } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { MAX_KIB, fullReference } from '../llms-full';

const playground = fileURLToPath(new URL('../', import.meta.url));
const index = readFileSync(join(playground, 'public/llms.txt'), 'utf8');
const raw = 'https://raw.githubusercontent.com/vchernoy/active-md/main/';
const read = (path: string) => readFileSync(new URL('../../../' + path, import.meta.url), 'utf8');

it('checks the local targets of the authoring links and renders each included example', () => {
  const full = fullReference();
  expect(full).toContain('@vchernoy/remark-active ' + JSON.parse(read('packages/remark/package.json')).version);
  expect(full).toContain('# Controls and directives');
  expect(full).not.toContain('Status: proposal');
  expect(MAX_KIB).toBe(96);
  expect(Buffer.byteLength(full)).toBeLessThanOrEqual(MAX_KIB * 1024);
  const examples = [];
  for (const [, target] of (index + '\n' + full).matchAll(/\]\(([^)]+)\)/g)) {
    if (target!.startsWith(raw)) {
      const path = target!.slice(raw.length);
      const document = read(path);
      if (path.startsWith('examples/') && !path.endsWith('README.md')) {
        expect(full).toContain(document.trim());
        examples.push(path);
      }
    } else if (target === 'https://github.com/vchernoy/active-md/blob/main/docs/CONTROLS.md#generated-rows') {
      expect(read('docs/CONTROLS.md')).toContain('## Generated rows');
    } else {
      expect(['https://activemd.app/', 'https://activemd.app/llms-full.txt']).toContain(target);
    }
  }
  expect(examples.length).toBeGreaterThan(0);
  for (const path of new Set(examples)) expect(renderActive(read(path), { quizManifest: true }).messages, path).toEqual([]);
});

it('fails on a bad example link or an oversized reference', () => {
  expect(() => fullReference(index.replace('examples/readable-controls.md', 'docs/DESIGN.md'))).toThrow(/example link/);
  const more = index.slice(index.indexOf('- [Readable controls]'));
  expect(() => fullReference(index + more.repeat(8))).toThrow(/exceeds 96 KiB/);
});

it('builds both authoring files at the GitHub Pages project root', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'active-md-pages-'));
  try {
    await build({ root: playground, base: '/active-md/', logLevel: 'silent', build: { outDir } });
    expect(readFileSync(join(outDir, 'llms.txt'), 'utf8')).toBe(index);
    expect(index).toContain('https://activemd.app/llms-full.txt');
    expect(readFileSync(join(outDir, 'llms-full.txt'), 'utf8')).toBe(fullReference());
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}, 60_000);

it('lists every built-in Calc function in the one-page summary (#654)', () => {
  const summary = fullReference().split('### Calc in one page')[1]?.split('\n### ')[0] ?? '';
  const names = [...Object.keys(BUILTINS), 'sum', 'len', 'mean', 'range', 'text', 'join'];
  expect(names.filter(name => !new RegExp('`' + name + '[`(]').test(summary))).toEqual([]);
});
