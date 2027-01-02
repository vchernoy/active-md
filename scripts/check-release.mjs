// Checks that the packages are ready to publish: one version everywhere (matching the tag, if given),
// internal dependencies pinned to it, and tarballs that contain only what consumers need.
// Usage: node scripts/check-release.mjs [v0.1.0]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Each package with the files it needs besides README.md and LICENSE.
const PACKAGES = {
  'packages/calc': ['dist/index.js', 'dist/index.d.ts'],
  'packages/remark': ['dist/index.js', 'dist/index.d.ts', 'dist/highlight.js', 'dist/highlight.d.ts'],
  'packages/runtime': ['dist/index.js', 'dist/index.d.ts', 'style.css', 'sketch.css', 'styles.css',
    'dist/highlight.js', 'dist/highlight.d.ts', 'dist/highlight-worker.js', 'dist/highlight-worker.d.ts',
    'dist/highlight-protocol.js', 'dist/highlight-protocol.d.ts',
    'dist/render.js', 'dist/render.d.ts', 'dist/render-worker.js', 'dist/render-worker.d.ts',
    'dist/render-protocol.js', 'dist/render-protocol.d.ts',
    'dist/render-worker-notices.txt',
    'highlight.css', 'highlight-notices.txt', 'css.d.ts'],
  'packages/cli': ['dist/check.js', 'dist/arguments.js', 'dist/help.js', 'dist/read-input.js', 'dist/deadline.js', 'dist/run-worker.js', 'dist/report.js',
    'dist/evaluate.js', 'dist/worker.js', 'dist/scenarios.js', 'dist/bounded-json.js', 'dist/modules.js', 'bin/activemd.js'],
};
const ALLOWED = [/^package\.json$/, /^README\.md$/, /^LICENSE$/, /^dist\//];

const problems = [];
const manifests = Object.entries(PACKAGES).map(([dir, needed]) => ({ dir, needed, pkg: JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) }));
const names = new Set(manifests.map(m => m.pkg.name));
const version = manifests[0].pkg.version;

const tag = process.argv[2];
if (tag && tag !== `v${version}`) problems.push(`tag ${tag} does not match package version ${version}`);
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) problems.push(`"${version}" is not a release version`);

for (const { dir, needed, pkg } of manifests) {
  if (pkg.version !== version) problems.push(`${pkg.name} is ${pkg.version}, expected ${version}`);
  if (pkg.private) problems.push(`${pkg.name} is private`);
  if (pkg.publishConfig?.access !== 'public') problems.push(`${pkg.name}: publishConfig.access must be "public"`);
  if (pkg.repository?.directory !== dir) problems.push(`${pkg.name}: repository.directory must be ${dir}`);
  for (const [dep, range] of Object.entries({ ...pkg.dependencies, ...pkg.peerDependencies })) {
    if (names.has(dep) && range !== version) problems.push(`${pkg.name} depends on ${dep}@${range}, expected ${version}`);
  }
  const rawPacked = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: dir, encoding: 'utf8' }));
  const packed = Array.isArray(rawPacked) ? rawPacked[0] : rawPacked[pkg.name];
  if (!packed || !Array.isArray(packed.files)) throw new Error(`Unexpected npm pack JSON for ${pkg.name}`);
  const files = packed.files.map(f => f.path);
  for (const f of files) if (!ALLOWED.some(re => re.test(f)) && !needed.includes(f)) problems.push(`${pkg.name} would publish ${f}`);
  for (const need of [...needed, ...Object.values(pkg.bin ?? {}), 'README.md', 'LICENSE']) {
    if (!files.includes(need)) problems.push(`${pkg.name} is missing ${need} (did the build run?)`);
  }
  if (files.some(f => /\.test\.|\/test\//.test(f))) problems.push(`${pkg.name} would publish tests`);
  console.log(`${pkg.name}@${pkg.version}: ${files.length} files, ${(packed.size / 1024).toFixed(1)} kB packed`);
}

// The render Worker ships prebuilt (the bundle step refuses leftover imports): that step ran, and its size is in check.
const worker = readFileSync('packages/runtime/dist/render-worker.js', 'utf8');
if (!worker.startsWith('/*! Includes third-party code')) problems.push('dist/render-worker.js is not the self-contained bundle (did the bundle step run?)');
if (Buffer.byteLength(worker) > 1_100_000) problems.push(`dist/render-worker.js is ${Buffer.byteLength(worker)} bytes (limit 1,100,000)`);

if (problems.length) {
  console.error(`\nNot ready to publish:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('\nReady to publish.');
