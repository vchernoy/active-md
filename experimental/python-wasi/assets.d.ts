import type { PythonRuntimeConfig } from './host.js';

export function preparePythonAssets(options: {
  archive: Uint8Array;
  worker: Uint8Array;
  frame: Uint8Array;
  origin: string;
  assetBase: string;
  enabled?: boolean;
}): { config: PythonRuntimeConfig; body: string; frameCSP: string };

export interface PackagedPythonAssets {
  config: PythonRuntimeConfig;
  body: string;
  frameCSP: string;
  worker: Uint8Array;
  archive: Uint8Array;
  manifest: object;
}
export function loadPythonAssets(options?: {
  enabled?: boolean;
  origin?: string;
  assetBase?: string;
  archivePath?: string | URL;
}): PackagedPythonAssets | null;
