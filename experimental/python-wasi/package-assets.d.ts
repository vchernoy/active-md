import type { PythonRuntimeConfig } from './host.js';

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
  dedicatedLoopback?: true;
  origin?: string;
  assetBase?: string;
  archivePath?: string | URL;
}): PackagedPythonAssets | null;
