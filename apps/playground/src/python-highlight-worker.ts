import { pythonHighlightReply } from '@vchernoy/active-runtime/highlight/worker';

const port = self as unknown as { onmessage: (event: MessageEvent<unknown>) => void; postMessage(message: unknown): void };
port.onmessage = event => {
  const reply = pythonHighlightReply(event.data);
  if (reply) port.postMessage(reply);
};
