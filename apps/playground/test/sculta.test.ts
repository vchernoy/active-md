// @vitest-environment jsdom
import source from '../../../examples/sculta-plate.md?raw';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount } from '@vchernoy/active-runtime';
import { renderActive } from '@vchernoy/remark-active';
import { mountSculta } from '../src/sculta';

const { createViewer, update, dispose } = vi.hoisted(() => ({
  createViewer: vi.fn(),
  update: vi.fn(),
  dispose: vi.fn(),
}));
vi.mock('../src/sculta-viewer', () => ({ createScultaViewer: createViewer }));

const cleanups: (() => void)[] = [];

function setup(markdown = source) {
  const root = document.createElement('div');
  root.innerHTML = renderActive(markdown).html;
  const mounted = mount(root);
  const stop = mountSculta(root, mounted.session);
  cleanups.push(() => { stop?.(); mounted.destroy(); });
  return { root, session: mounted.session, stop };
}

beforeEach(() => {
  createViewer.mockReset().mockResolvedValue({ update, dispose });
  update.mockReset();
  dispose.mockReset();
});
afterEach(() => { cleanups.splice(0).forEach(cleanup => cleanup()); });

it('leaves unknown template names as code', () => {
  const { root, stop } = setup(source.replace('\nmounting-plate\n', '\nunknown-model\n'));
  expect(stop).toBeUndefined();
  expect(root.querySelector('code.language-sculta')?.textContent?.trim()).toBe('unknown-model');
  expect(createViewer).not.toHaveBeenCalled();
});

it('waits for visibility and uses current dimensions when revealed again', async () => {
  const { session, root } = setup();
  expect(createViewer).not.toHaveBeenCalled();
  session.set('showModel', 1);
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  session.set('showModel', 0);
  session.set('thickness', 12);
  expect(update).toHaveBeenCalledTimes(1);
  session.set('showModel', 1);
  expect(update).toHaveBeenCalledTimes(2);
  expect(root.querySelector('.sculta-model')?.getAttribute('data-sculta-dimensions')).toBe('80,40,12,8,20');
  expect(createViewer).toHaveBeenCalledTimes(1);
});

it('rejects invalid dimensions before requesting the viewer and recovers with valid values', async () => {
  const { session, root } = setup(source.replace('40..160', '40..200'));
  expect(session.set('length', 200)).toBeUndefined();
  session.set('showModel', 1);
  expect(root.querySelector('[role=status]')?.textContent).toContain('out of range');
  expect(createViewer).not.toHaveBeenCalled();
  session.set('length', 80);
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(root.querySelector('[role=status]')?.textContent).toBe('');
});

it('reports viewer load failure and can retry on a later change', async () => {
  createViewer.mockRejectedValueOnce(new Error('WebGL unavailable'));
  const { session, root } = setup();
  session.set('showModel', 1);
  await vi.waitFor(() => expect(root.querySelector('[role=status]')?.textContent).toContain('could not start'));
  expect(update).not.toHaveBeenCalled();
  session.set('thickness', 12);
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(createViewer).toHaveBeenCalledTimes(2);
});

it('disposes a viewer that finishes loading after its document closes', async () => {
  let finish: ((viewer: { update: typeof update; dispose: typeof dispose }) => void) | undefined;
  createViewer.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const { session, stop } = setup();
  session.set('showModel', 1);
  await vi.waitFor(() => expect(createViewer).toHaveBeenCalledTimes(1));
  stop?.();
  finish?.({ update, dispose });
  await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
  expect(update).not.toHaveBeenCalled();
});
