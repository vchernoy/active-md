import type { Mounted } from '@vchernoy/active-runtime';

const fields = ['length', 'width', 'thickness', 'holeDiameter', 'holeOffset'] as const;
type Dimensions = [number, number, number, number, number];

type Viewer = Awaited<ReturnType<typeof import('./sculta-viewer')['createPlateViewer']>>;

/** An enabled host mounts at most one known model per document. */
export function mountScultaPlate(root: HTMLElement, session: Mounted['session']): (() => void) | undefined {
  const marker = Array.from(root.querySelectorAll('pre > code.language-sculta'))
    .find(code => code.textContent?.trim() === 'mounting-plate');
  if (!marker) return;

  const panel = document.createElement('div');
  panel.className = 'sculta-plate';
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
    const values = fields.map(name => {
      const result = session.get(name);
      return result?.kind === 'value' ? result.value : NaN;
    });
    const [length, width, thickness, diameter, offset] = values as Dimensions;
    if (!values.every(Number.isFinite) || length < 40 || length > 160 ||
        width < 24 || width > 100 || thickness < 2 || thickness > 20 ||
        diameter < 4 || diameter > 16 || offset < diameter / 2 || offset + diameter / 2 >= length / 2) {
      status.textContent = 'The plate dimensions are out of range.';
      panel.removeAttribute('data-plate-dimensions');
      viewer?.dispose();
      viewer = undefined;
      signature = '';
      return;
    }

    if (!viewer) {
      if (pending) return;
      pending = true;
      status.textContent = 'Loading the 3D model…';
      void import('./sculta-viewer').then(module => module.createPlateViewer(panel)).then(created => {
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
      viewer.update(length, width, thickness, diameter, offset);
      signature = next;
      panel.dataset.plateDimensions = next;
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
