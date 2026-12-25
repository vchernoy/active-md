// Preflight every package before any publish: a retry may skip only the same source commit.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Published in this order, dependencies first.
export const PACKAGES = ['packages/calc', 'packages/remark', 'packages/runtime', 'packages/cli'];
// Packages that npm does not let this workflow publish yet, so a release must not try: it would fail after the
// others are already out. Move one to the end of PACKAGES once its first version is on npm and this workflow is
// its trusted publisher (docs/RELEASING.md).
export const BY_HAND = [];

export function publishedVersion(spec, run = execFileSync) {
  let json;
  try {
    json = run('npm', ['view', spec, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    // Only npm's explicit not-found result permits a new publication. Network/auth errors fail closed.
    let result;
    try { result = JSON.parse(String(error.stdout)); } catch { /* Not a structured npm response. */ }
    if (result?.error?.code === 'E404') return undefined;
    throw new Error(`Cannot verify ${spec}: npm lookup failed`, { cause: error });
  }
  return JSON.parse(json);
}

export async function publishRelease(expectedSha, manifests, {
  lookup = publishedVersion,
  publish = dir => execFileSync('npm', ['publish', '--workspace', dir, '--provenance', '--access', 'public'], { stdio: 'inherit' }),
  log = console.log,
  byHand = [],
} = {}) {
  if (!/^[0-9a-f]{40}$/.test(expectedSha ?? '')) throw new Error('A full source commit SHA is required');
  const plan = [];
  for (const { dir, name, version } of manifests) {
    const spec = `${name}@${version}`;
    const published = await lookup(spec);
    if (published !== undefined && (
      published?.name !== name || published?.version !== version || published?.gitHead !== expectedSha
    )) {
      throw new Error(`${spec} is already published without matching source commit ${expectedSha}; refusing to publish or tag a mixed release`);
    }
    plan.push({ dir, spec, exists: published !== undefined });
  }
  // All registry checks have succeeded. Publish missing packages in dependency order.
  for (const item of plan) {
    if (item.exists) log(`${item.spec} already published from ${expectedSha}; skipping.`);
    else await publish(item.dir);
  }
  // "::warning::" shows the line on the summary page of the GitHub Actions run.
  for (const { name, version } of byHand) {
    log(`::warning::${name}@${version} was not published: this workflow does not publish ${name} yet. See "First version of a new package" in docs/RELEASING.md.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const manifest = dir => {
    const { name, version } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
    return { dir, name, version };
  };
  await publishRelease(process.argv[2], PACKAGES.map(manifest), { byHand: BY_HAND.map(manifest) });
}
