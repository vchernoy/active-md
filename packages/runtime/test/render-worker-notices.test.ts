import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Like the installed CLI tests, this checks built artifacts. CI's typecheck builds them first.
const built = existsSync(new URL('../dist/render-worker.js', import.meta.url));
const require = createRequire(import.meta.url);

describe.skipIf(!built)('the distributed render Worker notices', () => {
  it('exposes ActiveMD’s full MIT notice alongside the bundled third-party notices', () => {
    const notices = readFileSync(require.resolve('@vchernoy/active-runtime/render/worker-notices.txt'), 'utf8');
    const license = readFileSync(new URL('../LICENSE', import.meta.url), 'utf8').trim();
    expect(notices).toContain(license);
    expect(notices).toMatch(/^katex \S+/m);
    expect(notices).toMatch(/^hast-util-sanitize \S+/m);
  });
});
