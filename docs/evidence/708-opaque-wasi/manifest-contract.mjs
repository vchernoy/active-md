/**
 * Hash-cycle-free, fixed-only release/CSP manifest contract for #708 research.
 * Zero external dependencies; does NOT authorize production rollout or execute Python.
 */
import { createHash } from 'node:crypto';

const SHA256_HEX = /^[0-9a-f]{64}$/;
const CSP_SHA256 = /^'sha256-[A-Za-z0-9+/]{43}='$/;
const FIXED_MODE = 'fixed-lesson-n-only';
const ALLOWED_ROOT_KEYS = ['artifact', 'bundles', 'csp', 'entrypoint', 'memory', 'notices', 'origins', 'schemaVersion'];
const ALLOWED_ARTIFACT_KEYS = ['archiveBytes', 'entries', 'sha256', 'unpackedBytes', 'version', 'wasmBytes', 'wasmSHA256'];
const ALLOWED_BUNDLE_KEYS = ['frame', 'host', 'worker'];
const ALLOWED_ASSET_KEYS = ['bytes', 'sha256'];
const ALLOWED_MEMORY_KEYS = ['importCount', 'initialPages', 'maxPages', 'shared'];
const ALLOWED_ORIGIN_KEYS = ['asset', 'parent'];
const ALLOWED_CSP_KEYS = ['connectSrc', 'defaultSrc', 'frameScriptHash', 'sandbox', 'workerSrc'];

const MAX_ARCHIVE_BYTES = 8 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 32 * 1024 * 1024;
const MAX_BUNDLE_BYTES = 512 * 1024;
const MAX_WASM_PAGES = 1024;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(obj, expected, label) {
  if (!isPlainObject(obj)) throw new Error(`${label} must be an object`);
  const actual = Object.keys(obj).sort();
  if (actual.length !== expected.length || actual.some((k, i) => k !== expected[i])) {
    throw new Error(`${label} keys must be exactly [${expected.join(', ')}]`);
  }
}

function positiveInt(value, max, label) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(`${label} must be an integer in 1..${max}`);
  }
}

function sha256Hex(value, label) {
  if (typeof value !== 'string' || !SHA256_HEX.test(value)) {
    throw new Error(`${label} must be a 64-char lowercase hex SHA-256`);
  }
}

function httpsOrigin(value, label) {
  if (typeof value !== 'string') throw new Error(`${label} must be a string`);
  let url;
  try { url = new URL(value); } catch { throw new Error(`${label} must be a valid URL`); }
  if (url.protocol !== 'https:' || url.origin !== value || url.search || url.hash || url.pathname !== '/') {
    throw new Error(`${label} must be a bare https:// origin with no path, query, or fragment`);
  }
}

export function cspHashForScript(source) {
  if (typeof source !== 'string') throw new Error('script source must be a string');
  const digest = createHash('sha256').update(source, 'utf8').digest('base64');
  return `'sha256-${digest}'`;
}

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

/**
 * Validate a fixed-only release manifest (without a self-referential releaseId).
 * Throws an Error with a specific, source-free reason on any violation.
 */
export function validateReleaseManifest(manifest) {
  exactKeys(manifest, ALLOWED_ROOT_KEYS, 'manifest');
  if (manifest.schemaVersion !== 1) throw new Error('manifest.schemaVersion must be 1');
  if (Object.hasOwn(manifest, 'releaseId')) throw new Error('manifest must not embed its own releaseId');

  const { artifact, bundles, csp, entrypoint, memory, notices, origins } = manifest;
  exactKeys(artifact, ALLOWED_ARTIFACT_KEYS, 'artifact');
  if (typeof artifact.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(artifact.version)) {
    throw new Error('artifact.version must be a pinned semver string');
  }
  sha256Hex(artifact.sha256, 'artifact.sha256');
  sha256Hex(artifact.wasmSHA256, 'artifact.wasmSHA256');
  positiveInt(artifact.archiveBytes, MAX_ARCHIVE_BYTES, 'artifact.archiveBytes');
  positiveInt(artifact.unpackedBytes, MAX_UNPACKED_BYTES, 'artifact.unpackedBytes');
  positiveInt(artifact.wasmBytes, artifact.unpackedBytes, 'artifact.wasmBytes');
  positiveInt(artifact.entries, 4096, 'artifact.entries');

  exactKeys(memory, ALLOWED_MEMORY_KEYS, 'memory');
  positiveInt(memory.initialPages, MAX_WASM_PAGES, 'memory.initialPages');
  positiveInt(memory.maxPages, MAX_WASM_PAGES, 'memory.maxPages');
  if (memory.initialPages > memory.maxPages) throw new Error('memory.initialPages exceeds maxPages');
  if (memory.shared !== false) throw new Error('memory.shared must be false');
  if (memory.importCount !== 42) throw new Error('memory.importCount must match audited 42 WASI imports');

  exactKeys(bundles, ALLOWED_BUNDLE_KEYS, 'bundles');
  for (const name of ALLOWED_BUNDLE_KEYS) {
    exactKeys(bundles[name], ALLOWED_ASSET_KEYS, `bundles.${name}`);
    positiveInt(bundles[name].bytes, MAX_BUNDLE_BYTES, `bundles.${name}.bytes`);
    sha256Hex(bundles[name].sha256, `bundles.${name}.sha256`);
  }

  exactKeys(entrypoint, ['maxN', 'minN', 'mode', 'programSHA256'], 'entrypoint');
  if (entrypoint.mode !== FIXED_MODE) throw new Error(`entrypoint.mode must be ${FIXED_MODE}`);
  if (entrypoint.minN !== 0 || entrypoint.maxN !== 100) throw new Error('entrypoint range must be 0..100');
  sha256Hex(entrypoint.programSHA256, 'entrypoint.programSHA256');

  exactKeys(origins, ALLOWED_ORIGIN_KEYS, 'origins');
  httpsOrigin(origins.parent, 'origins.parent');
  httpsOrigin(origins.asset, 'origins.asset');
  if (origins.parent === origins.asset) throw new Error('origins.asset must be distinct from origins.parent');

  exactKeys(csp, ALLOWED_CSP_KEYS, 'csp');
  if (csp.defaultSrc !== "'none'") throw new Error("csp.defaultSrc must be 'none'");
  if (csp.connectSrc !== "'none'") throw new Error("csp.connectSrc must be 'none'");
  if (csp.workerSrc !== 'blob:') throw new Error('csp.workerSrc must be blob:');
  if (csp.sandbox !== 'allow-scripts') throw new Error('csp.sandbox must be allow-scripts');
  if (typeof csp.frameScriptHash !== 'string' || !CSP_SHA256.test(csp.frameScriptHash)) {
    throw new Error("csp.frameScriptHash must be a valid 'sha256-...' directive");
  }

  exactKeys(notices, ['hostManifestSHA256', 'sourceManifestSHA256'], 'notices');
  sha256Hex(notices.sourceManifestSHA256, 'notices.sourceManifestSHA256');
  sha256Hex(notices.hostManifestSHA256, 'notices.hostManifestSHA256');

  return true;
}

/**
 * Derive an immutable release directory ID by hashing the validated canonical manifest
 * (excluding any derived ID itself, avoiding the bootstrap hash cycle).
 */
export function deriveReleaseId(manifest) {
  validateReleaseManifest(manifest);
  const digest = createHash('sha256').update(canonicalJson(manifest), 'utf8').digest('hex');
  return `pywasi-${digest.slice(0, 24)}`;
}
