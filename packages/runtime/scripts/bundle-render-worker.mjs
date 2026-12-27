// Replace the compiled dist/render-worker.js with one self-contained file, so a host's bundler needs
// no settings: dependencies are resolved here, with the `worker` condition that keeps the Markdown
// parser's entity decoder off the DOM. Writes the licenses of everything bundled next to it.
import { build } from 'esbuild';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: ['src/render-worker.ts'],
  outfile: 'dist/render-worker.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  conditions: ['worker', 'browser'],
  target: 'es2022',
  minify: true,
  metafile: true,
  legalComments: 'none',
  banner: { js: '/*! Includes third-party code; see render-worker-notices.txt in @vchernoy/active-runtime. */' },
  logLevel: 'warning',
});

const output = metafile.outputs['dist/render-worker.js'];
// A host's bundler must have nothing left to resolve.
if (output.imports.length) throw new Error(`the render Worker still imports ${output.imports.map(i => i.path).join(', ')}`);
// The compiler's map describes the file this one replaced.
rmSync(join(root, 'dist/render-worker.js.map'), { force: true });

/** Packages published without a license file, with the copyright holder their readme names. */
const WITHOUT_LICENSE_FILE = { 'remark-math': 'Junyoung Choi' };
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** The directory of the package that owns a bundled file. */
function packageDir(file) {
  let dir = dirname(resolve(root, file));
  // Skip the nameless package.json files that only set a module type.
  while (!existsSync(join(dir, 'package.json')) || !JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name) {
    dir = dirname(dir);
  }
  return dir;
}

const packages = new Map();
for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
  if (!bytesInOutput) continue;
  const dir = packageDir(file);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  // This repository's packages share the ActiveMD notice included below.
  if (pkg.name.startsWith('@vchernoy/')) continue;
  const texts = readdirSync(dir).filter(name => /^(licen[cs]e|copying|notice)/i.test(name)).sort()
    .map(name => readFileSync(join(dir, name), 'utf8').trim());
  if (!texts.length) {
    const holder = WITHOUT_LICENSE_FILE[pkg.name];
    if (!holder || pkg.license !== 'MIT') throw new Error(`${pkg.name}@${pkg.version} has no license file to include`);
    texts.push(`The npm package declares MIT and ships no license file.\n\nMIT License\n\nCopyright (c) ${holder}\n\n${MIT}`);
  }
  packages.set(`${pkg.name} ${pkg.version}`, texts.join('\n\n'));
}
writeFileSync(join(root, 'dist/render-worker-notices.txt'),
  'ActiveMD and third-party code bundled in dist/render-worker.js.\n\n' +
  'ActiveMD\n\n' + readFileSync(join(root, 'LICENSE'), 'utf8').trim() + '\n\n' + '-'.repeat(72) + '\n\n' +
  [...packages].sort(([a], [b]) => a < b ? -1 : 1).map(([name, text]) => `${name}\n\n${text}\n`).join('\n' + '-'.repeat(72) + '\n\n'));
