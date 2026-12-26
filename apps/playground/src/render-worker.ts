import { renderJob } from './render-job';
import type { RenderRequest } from './render-protocol';

const port = self as unknown as { onmessage: (event: MessageEvent<RenderRequest>) => void; postMessage(message: unknown): void };
port.onmessage = ({ data }) => {
  port.postMessage({ id: data.id, ...renderJob(data) });
};
// Imports are loaded before accepting work; the host bounds this startup separately.
port.postMessage({ kind: 'ready' });
