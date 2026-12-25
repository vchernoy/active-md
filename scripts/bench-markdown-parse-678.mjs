// Research-only bounded benchmark. Run from a built checkout with Node >=22.
// No network and no deployed service. Each render runs in an isolated child with a deadline.
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const fixtures = {
  nestedEmphasis: n => '*a '.repeat(n) + 'x' + ' a*'.repeat(n),
  nestedStrong: n => '**a '.repeat(n) + 'x' + ' a**'.repeat(n),
  nestedImage: n => '!['.repeat(n) + 'x' + '](b)'.repeat(n),
  setext: n => 'a\n==\n'.repeat(n),
  incompleteHtml: n => 'a <?'.repeat(n),
  ordinary: n => 'A plain sentence.\n\n'.repeat(n),
  fencedLiteral: n => '\x60\x60\x60text\n' + '*a '.repeat(n) + 'x' + ' a*'.repeat(n) + '\n\x60\x60\x60',
};

function fixture(name, size) {
  const make = fixtures[name];
  const offset = Buffer.byteLength(make(0));
  const perUnit = Buffer.byteLength(make(1)) - offset;
  return make(Math.max(0, Math.floor((size - offset) / perUnit)));
}

if (process.argv[2] === '--child') {
  const [name, size, stage] = process.argv.slice(3);
  const input = fixture(name, Number(size));
  const { createProcessor, renderActive } = await import('../packages/remark/dist/index.js');
  const unified = (await import('unified')).unified;
  const remarkParse = (await import('remark-parse')).default;
  const remarkGfm = (await import('remark-gfm')).default;
  const remarkDirective = (await import('remark-directive')).default;
  const remarkMath = (await import('remark-math')).default;
  // Warm the relevant builder/imports on an ordinary tiny page, not the measured shape.
  renderActive('A short warmup.\n');
  const start = performance.now();
  let messages = 0;
  if (stage === 'upstream') unified().use(remarkParse).use(remarkGfm).use(remarkDirective).use(remarkMath).parse(input);
  else if (stage === 'parse') createProcessor().parse(input);
  else messages = renderActive(input).messages.length;
  console.log(JSON.stringify({ name, bytes: Buffer.byteLength(input), stage, ms: Math.round((performance.now() - start) * 10) / 10, messages }));
} else {
  for (const name of Object.keys(fixtures)) {
    for (const size of [2048, 4096, 8192]) {
      for (const stage of ['upstream', 'parse', 'render']) {
        const result = spawnSync(process.execPath,
          ['--max-old-space-size=384', fileURLToPath(import.meta.url), '--child', name, String(size), stage],
          { encoding: 'utf8', timeout: 3500, maxBuffer: 1024 * 1024 });
        if (result.status === 0) console.log(result.stdout.trim());
        else console.log(JSON.stringify({ name, bytes: Buffer.byteLength(fixture(name, size)), stage, outcome: result.error?.code === 'ETIMEDOUT' ? 'deadline 3500ms (includes process startup)' : 'child failed/limited' }));
      }
    }
  }
}
