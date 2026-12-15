import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { loadSculta, evaluate, free } = vi.hoisted(() => ({
  loadSculta: vi.fn(), evaluate: vi.fn(), free: vi.fn(),
}));
vi.mock('sculta-3d/edge', () => ({ loadSculta }));
vi.mock('sculta-3d/sculta.wasm?url&no-inline', () => ({ default: '/engine.wasm' }));
vi.mock('../src/sculta-limits', async importOriginal => ({
  ...await importOriginal<typeof import('../src/sculta-limits')>(),
  // These tests exercise load/evaluation error classification, not the memory rewriter.
  limitScultaMemory: (bytes: Uint8Array) => bytes,
}));

const scope = {
  onmessage: undefined as ((event: { data: unknown }) => Promise<void>) | undefined,
  postMessage: vi.fn(),
};
const fetchEngine = vi.fn();
const emptyModule = () => new Response(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));

beforeEach(() => {
  vi.resetModules();
  scope.onmessage = undefined;
  scope.postMessage.mockReset();
  fetchEngine.mockReset().mockImplementation(async () => emptyModule());
  evaluate.mockReset();
  free.mockReset();
  loadSculta.mockReset().mockResolvedValue({ createSession: () => ({
    eval: evaluate, free, exportSceneBytes: () => new Uint8Array([1]),
  }) });
  vi.stubGlobal('self', scope);
  vi.stubGlobal('fetch', fetchEngine);
});
afterEach(() => { vi.unstubAllGlobals(); });

it('marks an engine load failure retryable and resets it for the next request', async () => {
  fetchEngine.mockResolvedValueOnce(new Response('', { status: 503 }));
  await import('../src/sculta-worker');
  await scope.onmessage!({ data: 'part = box(1, 2, 3)' });
  expect(scope.postMessage.mock.calls[0]?.[0]).toEqual({
    ok: false, retryable: true, message: 'Sculta could not load.',
  });
  await scope.onmessage!({ data: 'part = box(1, 2, 3)' });
  expect(scope.postMessage.mock.calls[1]?.[0]).toMatchObject({ ok: true });
  expect(fetchEngine).toHaveBeenCalledTimes(2);
});

it('keeps a script evaluation error non-retryable and frees the session', async () => {
  evaluate.mockImplementationOnce(() => { throw new Error('Invalid script.'); });
  await import('../src/sculta-worker');
  await scope.onmessage!({ data: 'invalid script' });
  expect(scope.postMessage.mock.calls[0]?.[0]).toEqual({
    ok: false, retryable: false, message: 'Invalid script.',
  });
  expect(free).toHaveBeenCalledTimes(1);
});
