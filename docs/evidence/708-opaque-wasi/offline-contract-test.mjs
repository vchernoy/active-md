import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { cspHashForScript, deriveReleaseId, validateReleaseManifest } from './manifest-contract.mjs';
import { verifyArtifactJson, verifyHelperPins, verifyNoticeDirectory, verifyNoticeSources } from './verify-provenance.mjs';

const here = fileURLToPath(new URL('./', import.meta.url));
const sha = text => createHash('sha256').update(text, 'utf8').digest('hex');

function sampleManifest() {
  const artifact = JSON.parse(readFileSync(join(here, 'artifact.json'), 'utf8'));
  return {
    schemaVersion: 1,
    artifact,
    memory: { initialPages: 640, maxPages: 1024, shared: false, importCount: 42 },
    bundles: {
      worker: { bytes: 12000, sha256: sha('worker') },
      frame: { bytes: 3200, sha256: sha('frame') },
      host: { bytes: 4800, sha256: sha('host') },
    },
    entrypoint: { mode: 'fixed-lesson-n-only', minN: 0, maxN: 100, programSHA256: sha('lesson') },
    origins: { parent: 'https://activemd.app', asset: 'https://python-sandbox.example' },
    csp: {
      defaultSrc: "'none'",
      connectSrc: "'none'",
      workerSrc: 'blob:',
      sandbox: 'allow-scripts',
      frameScriptHash: cspHashForScript('/* bootstrap */'),
    },
    notices: { sourceManifestSHA256: sha('sources'), hostManifestSHA256: sha('host-notices') },
  };
}

test('validates checked-in artifact, notice sources, and helper integrity pins offline', () => {
  const artifact = JSON.parse(readFileSync(join(here, 'artifact.json'), 'utf8'));
  const sources = JSON.parse(readFileSync(join(here, 'notice-sources.json'), 'utf8'));
  const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(join(here, 'package-lock.json'), 'utf8'));

  assert.equal(verifyArtifactJson(artifact), true);
  assert.equal(verifyNoticeSources(sources), 11);
  assert.equal(verifyHelperPins(pkg, lock).length, 3);
});

test('accepts a valid fixed-only manifest and derives deterministic cycle-free release ID', () => {
  const m = sampleManifest();
  assert.equal(validateReleaseManifest(m), true);
  const id1 = deriveReleaseId(m);
  const reordered = { notices: m.notices, csp: m.csp, origins: m.origins, entrypoint: m.entrypoint, bundles: m.bundles, memory: m.memory, artifact: m.artifact, schemaVersion: m.schemaVersion };
  const id2 = deriveReleaseId(reordered);
  assert.match(id1, /^pywasi-[0-9a-f]{24}$/);
  assert.equal(id1, id2);
});

test('rejects tampered, cyclic, shared-memory, arbitrary-entrypoint, and same-origin manifests', () => {
  const cases = [
    m => { m.releaseId = 'pywasi-self'; },
    m => { m.memory.shared = true; },
    m => { m.memory.importCount = 43; },
    m => { m.entrypoint.mode = 'arbitrary-source'; },
    m => { m.entrypoint.maxN = 101; },
    m => { m.origins.asset = m.origins.parent; },
    m => { m.origins.asset = 'https://python-sandbox.example/?v=1'; },
    m => { m.origins.parent = 'http://activemd.app'; },
    m => { m.csp.connectSrc = "'self'"; },
    m => { m.csp.frameScriptHash = "'unsafe-inline'"; },
    m => { m.bundles.worker.sha256 = m.bundles.worker.sha256.toUpperCase(); },
    m => { m.extra = true; },
  ];
  for (const mutate of cases) {
    const m = sampleManifest();
    mutate(m);
    assert.throws(() => validateReleaseManifest(m));
  }
});

test('rejects mutable branch refs and tampered/symlinked notice directories', () => {
  assert.throws(() => verifyNoticeSources({ a: { url: 'https://raw.githubusercontent.com/org/repo/main/LICENSE', sha256: sha('x') } }));
  assert.throws(() => verifyNoticeSources({ a: { url: 'http://example.com/LICENSE', sha256: sha('x') } }));

  const dir = mkdtempSync(join(tmpdir(), 'pywasi-notices-'));
  try {
    writeFileSync(join(dir, 'LICENSE-A'), 'alpha');
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ 'LICENSE-A': sha('alpha') }));
    assert.equal(verifyNoticeDirectory(dir), 1);

    writeFileSync(join(dir, 'LICENSE-A'), 'tampered');
    assert.throws(() => verifyNoticeDirectory(dir), /Digest mismatch/);

    writeFileSync(join(dir, 'LICENSE-A'), 'alpha');
    writeFileSync(join(dir, 'EXTRA'), 'extra');
    assert.throws(() => verifyNoticeDirectory(dir), /do not match/);
    rmSync(join(dir, 'EXTRA'));

    rmSync(join(dir, 'LICENSE-A'));
    symlinkSync(join(here, 'artifact.json'), join(dir, 'LICENSE-A'));
    assert.throws(() => verifyNoticeDirectory(dir), /regular file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
