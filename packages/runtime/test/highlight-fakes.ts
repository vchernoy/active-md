import { vi } from 'vitest';
import { highlightBytes } from '@vchernoy/remark-active/highlight';
import type { CodeBlock } from '../src/highlight-blocks.js';

export type Message = { id: number; source?: string; ready?: true };

/** A worker that answers only when a test says so. */
export class FakeWorker extends EventTarget {
  sent: Message[] = [];
  ended = 0;
  postMessage(message: Message) { this.sent.push(message); }
  terminate() { this.ended++; }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })); }
  /** Answer the last message: ready, or the whole source in one color. */
  answer() {
    const { id, source } = this.sent.at(-1)!;
    this.reply(source === undefined ? { id, ready: true, segments: null } : { id, segments: [['keyword', source]] });
  }
  sources() { return this.sent.flatMap(({ source }) => source ?? []); }
  asWorker() { return this as unknown as Worker; }
}

/** Marked blocks on the page, in one root. */
export function codeBlocks(...sources: string[]): CodeBlock[] {
  const root = document.createElement('div');
  document.body.append(root);
  return sources.map(source => {
    const pre = root.appendChild(document.createElement('pre'));
    const code = pre.appendChild(document.createElement('code'));
    code.className = 'language-python';
    code.setAttribute('data-active-highlight', 'python');
    code.textContent = source;
    return { root, code, text: code.firstChild!, source, bytes: highlightBytes(source)! };
  });
}

export const isColored = ({ code }: CodeBlock): boolean => code.querySelector('span') !== null;

export function selectCode({ code }: CodeBlock): void {
  const range = document.createRange();
  range.selectNodeContents(code);
  document.getSelection()!.addRange(range);
}

export const useFakeClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
