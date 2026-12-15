import { loadSculta } from 'sculta-3d/edge';
import wasmUrl from 'sculta-3d/sculta.wasm?url&no-inline';
import { limitScultaMemory, MAX_SCULTA_MESH, MAX_SCULTA_SOURCE } from './sculta-limits';

export type ScultaReply = { ok: true; mesh: ArrayBuffer } | { ok: false; message: string; retryable: boolean };

let engine: ReturnType<typeof loadSculta> | undefined;

self.onmessage = async ({ data: script }: MessageEvent<unknown>) => {
  let reply: ScultaReply;
  let retryable = false;
  try {
    if (typeof script !== 'string' || script.length > MAX_SCULTA_SOURCE) throw new Error('Sculta script is too long.');
    retryable = true;
    const sculta = await (engine ??= fetch(wasmUrl).then(async response => {
      if (!response.ok) throw new Error('Sculta could not load.');
      const module = await WebAssembly.compile(limitScultaMemory(new Uint8Array(await response.arrayBuffer())));
      if (WebAssembly.Module.imports(module).length) throw new Error('Unsupported Sculta WASM imports.');
      return loadSculta(module);
    }).catch(error => {
      engine = undefined;
      throw error;
    }));
    retryable = false;
    const session = sculta.createSession();
    try {
      session.eval(script, { strict: true });
      const bytes = session.exportSceneBytes('glb');
      if (bytes.byteLength > MAX_SCULTA_MESH) throw new Error('Sculta model is too large.');
      reply = { ok: true, mesh: new Uint8Array(bytes).buffer };
    } finally {
      session.free();
    }
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) engine = undefined;
    reply = { ok: false, retryable, message: error instanceof Error ? error.message.slice(0, 300) : 'Sculta could not build the model.' };
  }
  self.postMessage(reply, reply.ok ? { transfer: [reply.mesh] } : undefined);
};
