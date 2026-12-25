import type { PythonRuntimeConfig } from './host.js';

export function preparePythonAssets(options: {
  archive: Uint8Array;
  worker: Uint8Array;
  frame: Uint8Array;
  origin: string;
  assetBase: string;
  enabled?: boolean;
  dedicatedLoopback?: true;
}): { config: PythonRuntimeConfig; body: string; frameCSP: string };
