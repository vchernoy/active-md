/**
 * Offline provenance and notice-ledger verifier for #708 research.
 * Validates checked-in notice-sources.json, artifact.json, package-lock.json helper pins,
 * and (when provided) a local directory of materialized notice files. Zero network access.
 */
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SHA256_HEX = /^[0-9a-f]{64}$/;
const SHA512_SRI = /^sha512-[A-Za-z0-9+/]{86}==$/;
const MUTABLE_REF = /\/(?:refs\/heads\/)?(?:main|master|HEAD)\//;
const RUNTIME_HELPERS = ['@bjorn3/browser_wasi_shim', '@noble/hashes', 'fflate'];

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function assertSha256(value, label) {
  if (typeof value !== 'string' || !SHA256_HEX.test(value)) {
    throw new Error(`${label}: expected 64-char lowercase hex SHA-256`);
  }
}

export function verifyNoticeSources(sources) {
  if (!sources || typeof sources !== 'object' || Array.isArray(sources)) {
    throw new Error('notice-sources.json must be an object');
  }
  const names = Object.keys(sources);
  if (names.length === 0) throw new Error('notice-sources.json must not be empty');
  for (const name of names) {
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.includes('..')) {
      throw new Error(`notice-sources.json: unsafe entry name "${name}"`);
    }
    const entry = sources[name];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`notice-sources.json[${name}]: must be an object`);
    }
    const keys = Object.keys(entry).sort();
    if (keys.join(',') !== 'sha256,url') {
      throw new Error(`notice-sources.json[${name}]: keys must be exactly [sha256, url]`);
    }
    if (typeof entry.url !== 'string' || !entry.url.startsWith('https://')) {
      throw new Error(`notice-sources.json[${name}]: url must use https://`);
    }
    if (MUTABLE_REF.test(entry.url)) {
      throw new Error(`notice-sources.json[${name}]: url must pin a commit/version, not a mutable branch ref`);
    }
    assertSha256(entry.sha256, `notice-sources.json[${name}].sha256`);
  }
  return names.length;
}

export function verifyArtifactJson(artifact) {
  const keys = Object.keys(artifact ?? {}).sort();
  if (keys.join(',') !== 'archiveBytes,entries,sha256,unpackedBytes,version,wasmBytes,wasmSHA256') {
    throw new Error('artifact.json keys do not match expected schema');
  }
  if (typeof artifact.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(artifact.version)) {
    throw new Error('artifact.json.version must be a pinned semver string');
  }
  assertSha256(artifact.sha256, 'artifact.json.sha256');
  assertSha256(artifact.wasmSHA256, 'artifact.json.wasmSHA256');
  for (const field of ['archiveBytes', 'unpackedBytes', 'entries', 'wasmBytes']) {
    if (!Number.isSafeInteger(artifact[field]) || artifact[field] < 1) {
      throw new Error(`artifact.json.${field} must be a positive integer`);
    }
  }
  if (artifact.wasmBytes >= artifact.unpackedBytes) {
    throw new Error('artifact.json.wasmBytes must be smaller than unpackedBytes');
  }
  return true;
}

export function verifyHelperPins(pkg, lock) {
  const packages = lock?.packages;
  if (!packages || typeof packages !== 'object') throw new Error('package-lock.json missing packages map');
  const verified = [];
  for (const name of RUNTIME_HELPERS) {
    const wanted = pkg?.dependencies?.[name];
    if (typeof wanted !== 'string' || !/^\d+\.\d+\.\d+$/.test(wanted)) {
      throw new Error(`package.json must pin exact version for ${name}`);
    }
    const locked = packages[`node_modules/${name}`];
    if (!locked || locked.version !== wanted) {
      throw new Error(`package-lock.json version mismatch for ${name}`);
    }
    if (typeof locked.integrity !== 'string' || !SHA512_SRI.test(locked.integrity)) {
      throw new Error(`package-lock.json missing sha512 integrity for ${name}`);
    }
    verified.push({ name, version: wanted, integrity: locked.integrity });
  }
  return verified;
}

export function verifyNoticeDirectory(dir, expectedManifestName = 'manifest.json') {
  const root = resolve(dir);
  const manifestPath = join(root, expectedManifestName);
  if (lstatSync(manifestPath).isSymbolicLink()) throw new Error(`${expectedManifestName} must not be a symlink`);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error(`${expectedManifestName} must be an object mapping filename -> sha256`);
  }
  const actual = readdirSync(root).filter(name => name !== expectedManifestName).sort();
  const expected = Object.keys(manifest).sort();
  if (actual.join('\0') !== expected.join('\0')) {
    throw new Error(`${expectedManifestName} entries do not match directory contents`);
  }
  for (const name of expected) {
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.includes('..')) {
      throw new Error(`Unsafe notice filename "${name}"`);
    }
    const target = resolve(root, name);
    if (!target.startsWith(root + sep)) throw new Error(`Path traversal detected for "${name}"`);
    const stat = lstatSync(target);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`Notice entry "${name}" must be a regular file`);
    const want = manifest[name];
    assertSha256(want, `${expectedManifestName}[${name}]`);
    const got = sha256(readFileSync(target));
    if (got !== want) throw new Error(`Digest mismatch for "${name}"`);
  }
  return expected.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = fileURLToPath(new URL('./', import.meta.url));
  const sourcesCount = verifyNoticeSources(JSON.parse(readFileSync(join(here, 'notice-sources.json'), 'utf8')));
  verifyArtifactJson(JSON.parse(readFileSync(join(here, 'artifact.json'), 'utf8')));
  const helpers = verifyHelperPins(
    JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')),
    JSON.parse(readFileSync(join(here, 'package-lock.json'), 'utf8')),
  );
  console.log(JSON.stringify({ ok: true, noticeSources: sourcesCount, helpers: helpers.length }));
}
