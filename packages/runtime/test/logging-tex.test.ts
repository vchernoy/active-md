// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import katex from 'katex';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '../src/index.js';

it.each(['message', 'errmessage', 'show'])('never hands console-writing command %s to KaTeX on render or live updates', async name => {
  const renderer = vi.spyOn(katex, 'renderToString');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const root = document.createElement('div');
  let live: ReturnType<typeof mount> | undefined;
  try {
    root.innerHTML = renderActive('~~~calc\ninput n = 1\n~~~\n\n$$ \\' + name + '{sample} + {{n}} $$').html;
    const title = "logging commands aren't supported in ActiveMD math";
    expect(root.querySelector('.katex-error')?.getAttribute('title')).toBe(title);
    live = mount(root, { loadKatex: async () => katex });
    live.session.set('n', 2); await live.settled();
    expect(root.querySelector('.katex-error')?.getAttribute('title')).toBe(title);
    expect(root.querySelector('.katex-error')?.textContent).toContain('+ {2}');
    expect(renderer).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  } finally { live?.destroy(); vi.restoreAllMocks(); }
});
