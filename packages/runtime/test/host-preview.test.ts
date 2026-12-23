import { JSDOM } from 'jsdom';
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount, type Mounted } from '../src/index.js';

/** The host example of the package's README, "Replace the document, and clean up" (#613). */
function preview(container: HTMLElement, locale = 'en-US') {
  let live: Mounted | undefined;
  const close = () => {
    live?.destroy();
    live = undefined;
    container.replaceChildren();
  };
  const show = (markdown: string) => {
    close();
    const { html, messages } = renderActive(markdown, { locale });
    container.innerHTML = html;
    live = mount(container, { locale });
    return messages;
  };
  return { show, close };
}

const page = (factor: number) => `\`\`\`calc\ninput n = 2 in 0..10\ntotal = n * ${factor}\n\`\`\`\n\n::edit[N]{input=n}\n\n:value[total]\n`;

it('replaces the document without doubling handlers, and stops after close', () => {
  const container = new JSDOM('<div id="c"></div>').window.document.getElementById('c')!;
  const type = (el: HTMLInputElement, value: string) => {
    el.value = value;
    el.dispatchEvent(new (el.ownerDocument.defaultView!.Event)('input', { bubbles: true }));
  };
  const input = () => container.querySelector<HTMLInputElement>('input')!;
  const total = () => container.querySelector('output')!;
  const host = preview(container);

  expect(host.show(page(10))).toEqual([]);
  type(input(), '3');
  expect(total().textContent).toBe('30');
  const [oldInput, oldTotal] = [input(), total()];

  expect(host.show(page(100))).toEqual([]);
  expect(total().textContent).toBe('200');
  type(input(), '3');
  expect(total().textContent).toBe('300');
  // The replaced document no longer reacts.
  type(oldInput, '5');
  expect(oldTotal.textContent).toBe('30');

  const [lastInput, lastTotal] = [input(), total()];
  host.close();
  expect(container.childNodes).toHaveLength(0);
  type(lastInput, '7');
  expect(lastTotal.textContent).toBe('300');
  host.close();
});

it('reports the errors of a broken document and still shows the next one', () => {
  const container = new JSDOM('<div id="c"></div>').window.document.getElementById('c')!;
  const host = preview(container);
  expect(host.show(page(1).replace('[total]', '[totl]'))).toEqual([expect.objectContaining({ line: 8, message: 'unknown name "totl"; did you mean "total"?' })]);
  expect(host.show(page(1))).toEqual([]);
  expect(container.querySelector('output')!.textContent).toBe('2');
});
