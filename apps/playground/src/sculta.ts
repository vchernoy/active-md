import type { Mounted } from '@vchernoy/active-runtime';
import { MAX_SCULTA_SOURCE } from './sculta-limits';

type Viewer = ReturnType<typeof import('./sculta-viewer')['createScultaViewer']>;
type Session = Mounted['session'];

/** Substitute only plain finite Calc numbers, never code or text from a Calc result. */
function interpolate(source: string, session: Session): string {
  const chunks = source.split(/(\{\{|\}\})/);
  let script = '';
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!;
    if (chunk === '}}') throw new Error('Unexpected closing braces in Sculta block.');
    if (chunk !== '{{') { script += chunk; continue; }
    const name = chunks[i + 1]?.trim() ?? '';
    if (chunks[i + 2] !== '}}' || !/^[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)*$/.test(name)) {
      throw new Error('Write a Calc variable name between double braces.');
    }
    const result = session.get(name);
    if (result?.kind !== 'value' || !Number.isFinite(result.value)) {
      throw new Error(`Sculta needs a finite Calc number for ${name}.`);
    }
    script += `(${result.value})`;
    i += 2;
  }
  if (script.length > MAX_SCULTA_SOURCE) throw new Error('Sculta script is too long.');
  return script;
}

/** Mount at most one Sculta block per Playground document. */
export function mountSculta(root: HTMLElement, session: Session): (() => void) | undefined {
  const marker = Array.from(root.querySelectorAll('pre > code.language-sculta'))
    .find(code => !code.closest('[data-active-question]'));
  if (!marker) return;
  const source = marker.textContent?.trim() ?? '';
  const panel = document.createElement('div');
  panel.className = 'sculta-model';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const notice = document.createElement('p');
  const license = document.createElement('a');
  license.href = `${import.meta.env.BASE_URL}licenses/sculta-3d-0.4.7.txt`;
  license.textContent = 'GPL-3.0-or-later license';
  const sourceLink = document.createElement('a');
  sourceLink.href = 'https://github.com/wrong-nebula/sculta/tree/v0.4.7';
  sourceLink.textContent = 'engine source';
  notice.append('Sculta 0.4.7 · ', license, ' · ', sourceLink);
  panel.append(status, notice);
  marker.parentElement!.replaceWith(panel);

  let viewer: Viewer | undefined;
  let pending = false;
  let destroyed = false;
  let attempted: string | undefined;
  const hidden = () => panel.closest('[data-active-when][hidden]') !== null;
  const refresh = () => {
    if (destroyed || hidden() || pending) return;
    let script: string;
    try {
      if (!source) throw new Error('Add a Sculta script to this block.');
      if (source.length > MAX_SCULTA_SOURCE) throw new Error('Sculta script is too long.');
      script = interpolate(source, session);
    } catch (error) {
      attempted = undefined;
      status.textContent = error instanceof Error ? error.message : 'Invalid Sculta script.';
      return;
    }
    if (script === attempted) return;

    pending = true;
    attempted = script;
    status.textContent = viewer ? 'Updating the 3D model…' : 'Loading the 3D model…';
    void (async () => {
      try {
        const module = viewer ? undefined : await import('./sculta-viewer');
        if (destroyed || hidden()) { attempted = undefined; return; }
        // A slider may have changed while the viewer module was downloading.
        if (interpolate(source, session) !== script) return;
        viewer ??= module!.createScultaViewer(panel);
        await viewer.update(script);
        if (!destroyed) status.textContent = '';
      } catch (error) {
        if (!viewer || (error instanceof Error && 'retryable' in error && error.retryable === true)) {
          attempted = undefined;
        }
        if (!destroyed) status.textContent = error instanceof Error ? error.message : 'Sculta could not build the model.';
      } finally {
        pending = false;
        // A transient failure waits for a user-driven refresh, never an immediate retry loop.
        if (attempted !== undefined) refresh();
      }
    })();
  };

  // ActiveMD subscribes first, so enclosing when blocks have already refreshed.
  const unsubscribe = session.subscribe(refresh);
  refresh();
  return () => {
    destroyed = true;
    unsubscribe();
    viewer?.dispose();
  };
}
