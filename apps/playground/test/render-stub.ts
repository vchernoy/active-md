// In place of the render Worker for a part of the page: it notes what was asked, and answers when the test says so.
import { renderActive } from '@vchernoy/remark-active';
import type { RenderOutcome } from '@vchernoy/active-runtime/render';
import { renderOptions, type Render } from '../src/render';

export function renderedText(text: string, colorCode = false): RenderOutcome {
  const { html, messages, quiz } = renderActive(text, renderOptions('en-US', colorCode));
  return { kind: 'ok', payload: { html, messages, ...(quiz ? { quiz } : {}) } };
}

export function stubRender() {
  const asked: { text: string; colorCode: boolean; resolve: (outcome: RenderOutcome) => void }[] = [];
  const render: Render = (text, colorCode = false) => new Promise(resolve => asked.push({ text, colorCode, resolve }));
  /** Answers the oldest question, with the rendered text unless told otherwise, and waits until the answer was used. */
  const answer = async (outcome?: RenderOutcome) => {
    const { text, colorCode, resolve } = asked.shift()!;
    resolve(outcome ?? renderedText(text, colorCode));
    await new Promise(done => setTimeout(done));
  };
  return { render, asked, answer };
}
