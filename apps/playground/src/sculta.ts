import type { Mounted } from '@vchernoy/active-runtime';

import { scultaModels } from './sculta-models';

type Viewer = Awaited<ReturnType<typeof import('./sculta-viewer')['createScultaViewer']>>;

/** An enabled host mounts at most one known model per document. */
export function mountSculta(root: HTMLElement, session: Mounted['session']): (() => void) | undefined {
  const marker = Array.from(root.querySelectorAll('pre > code.language-sculta'))
    .find(code => scultaModels.has(code.textContent?.trim() ?? ''));
  if (!marker) return;
  const model = scultaModels.get(marker.textContent!.trim())!;

  const panel = document.createElement('div');
  panel.className = 'sculta-model';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  panel.append(status);
  marker.parentElement!.replaceWith(panel);

  let viewer: Viewer | undefined;
  let pending = false;
  let destroyed = false;
  let signature = '';
  const hidden = () => panel.closest('[data-active-when][hidden]') !== null;

  const refresh = () => {
    if (destroyed || hidden()) return;
    const values = model.fields.map(([name, min, max]) => {
      const result = session.get(name);
      return result?.kind === 'value' && result.value >= min && result.value <= max ? result.value : NaN;
    });
    const geometry = values.every(Number.isFinite) ? model.build(values) : undefined;
    if (!geometry) {
      status.textContent = 'The model dimensions are out of range.';
      panel.removeAttribute('data-sculta-dimensions');
      viewer?.dispose();
      viewer = undefined;
      signature = '';
      return;
    }

    if (!viewer) {
      if (pending) return;
      pending = true;
      status.textContent = 'Loading the 3D model…';
      void import('./sculta-viewer').then(module => module.createScultaViewer(panel, model.label)).then(created => {
        if (destroyed) { created.dispose(); return; }
        viewer = created;
        refresh();
      }).catch(() => {
        if (!destroyed) status.textContent = 'The 3D viewer could not start. It requires WebGL and WebAssembly.';
      }).finally(() => { pending = false; });
      return;
    }

    const next = values.join(',');
    if (next === signature) return;
    try {
      viewer.update(geometry);
      signature = next;
      panel.dataset.scultaDimensions = next;
      status.textContent = '';
    } catch {
      status.textContent = 'The 3D model could not be built for these dimensions.';
    }
  };

  // ActiveMD subscribes first, so the surrounding when blocks have already refreshed.
  const unsubscribe = session.subscribe(refresh);
  refresh();
  return () => {
    destroyed = true;
    unsubscribe();
    viewer?.dispose();
  };
}
