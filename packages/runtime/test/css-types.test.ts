import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const tsc = join(root, 'node_modules/.bin/tsc');

test('CSS side-effect exports type-check cleanly under TypeScript 7 (#774)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'active-css-types-'));
  try {
    mkdirSync(join(dir, 'node_modules/@vchernoy'), { recursive: true });
    symlinkSync(join(root, 'packages/runtime'), join(dir, 'node_modules/@vchernoy/active-runtime'));
    symlinkSync(join(root, 'packages/remark'), join(dir, 'node_modules/@vchernoy/remark-active'));
    symlinkSync(join(root, 'packages/calc'), join(dir, 'node_modules/@vchernoy/calc'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
    const file = join(dir, 'check.ts');
    writeFileSync(file, [
      "import '@vchernoy/active-runtime/style.css';",
      "import '@vchernoy/active-runtime/styles.css';",
      "import '@vchernoy/active-runtime/sketch.css';",
      "import '@vchernoy/active-runtime/highlight.css';",
      "import { mount } from '@vchernoy/active-runtime';",
      "import { renderActive } from '@vchernoy/remark-active';",
      "const { html } = renderActive(':value[1 + 1]');",
      'void html; void mount;',
    ].join('\n'));
    execFileSync(tsc, [
      '--noEmit', '--strict', '--noUncheckedSideEffectImports',
      '--module', 'nodenext', '--moduleResolution', 'nodenext', '--target', 'es2022',
      file,
    ], { encoding: 'utf8' });
    expect(true).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
