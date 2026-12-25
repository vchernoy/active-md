export interface PythonRuntimeConfig {
  enabled?: boolean;
  /** Disposable explicit localhost→127.0.0.1 fixture; no production use. */
  dedicatedLoopback?: true;
  assetBase?: string;
  workerSHA?: string;
  frameSHA?: string;
}
export interface PythonInput {
  source: string;
  fixture: string;
  n: number;
  trace?: boolean;
}
export interface PythonResult {
  status: 'result';
  exit: number | null;
  error: string;
  output: string;
  stderr: string;
  truncated: boolean;
  trace: number[];
  traceTruncated: boolean;
  hostCalls: number;
  denials: number;
  compiledMs: number;
  runMs: number;
  finalPages: number;
  maxBlocked: boolean;
  imports: number;
}
export type PythonOutcome = PythonResult |
  { status: 'disabled' | 'invalid' | 'stopped' } |
  { status: 'error'; error: string } |
  { status: 'timeout'; phase: 'absolute' | 'startup' | 'worker' };
export interface PythonRunner {
  run(input: PythonInput, options?: { signal?: AbortSignal; onRunning?: () => void }): Promise<PythonOutcome>;
  stop(): void;
  dispose(): void;
}
export function createPythonRunner(config?: PythonRuntimeConfig): PythonRunner;
