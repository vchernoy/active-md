import {
  AmbientLight, Box3, Color, DirectionalLight, Group, LoadingManager, Mesh,
  PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { ScultaReply } from './sculta-worker';

const BUILD_TIMEOUT = 12_000;

export function createScultaViewer(panel: HTMLElement) {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.setAttribute('aria-label', 'Sculta model in 3D');
  renderer.domElement.setAttribute('role', 'img');
  panel.append(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color('#e4edf7');
  scene.add(new AmbientLight(0xffffff, 1.6));
  const key = new DirectionalLight(0xffffff, 3);
  key.position.set(1, 2, 3);
  scene.add(key);
  const camera = new PerspectiveCamera(42, 1, 0.1, 2000);
  camera.position.set(120, 110, 150);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minDistance = 25;
  controls.maxDistance = 650;
  const draw = () => renderer.render(scene, camera);
  controls.addEventListener('change', draw);
  const resize = () => {
    const { clientWidth, clientHeight } = renderer.domElement;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    draw();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(renderer.domElement);

  const manager = new LoadingManager();
  manager.setURLModifier(() => { throw new Error('Sculta models cannot request external assets.'); });
  const loader = new GLTFLoader(manager);
  let model: Group | undefined;
  let scale: number | undefined;
  let worker: Worker | undefined;
  let cancel: (() => void) | undefined;
  let disposed = false;
  let revision = 0;
  const disposeMesh = (root: Group) => {
    root.traverse(object => {
      if (!(object instanceof Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) material.dispose();
    });
    root.removeFromParent();
  };

  const renderScript = (script: string): Promise<ArrayBuffer> => new Promise((resolve, reject) => {
    let instance: Worker;
    try {
      instance = worker ??= new Worker(new URL('./sculta-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      reject(Object.assign(new Error('Sculta could not start the geometry engine.'), { retryable: true }));
      return;
    }
    const settled = () => {
      clearTimeout(timer);
      instance.onmessage = null;
      instance.onerror = null;
      cancel = undefined;
    };
    const fail = (message: string) => {
      settled();
      instance.terminate();
      worker = undefined;
      reject(Object.assign(new Error(message), { retryable: true }));
    };
    const timer = setTimeout(() => fail('Sculta exceeded its time limit.'), BUILD_TIMEOUT);
    cancel = () => fail('Sculta viewer was closed.');
    instance.onerror = () => fail('Sculta could not start the geometry engine.');
    instance.onmessage = ({ data }: MessageEvent<ScultaReply>) => {
      settled();
      if (data.ok) resolve(data.mesh);
      else reject(Object.assign(new Error(data.message), { retryable: data.retryable }));
    };
    instance.postMessage(script);
  });

  return {
    async update(script: string) {
      const mesh = await renderScript(script);
      if (disposed) return;
      const { scene: next } = await loader.parseAsync(mesh, '');
      if (disposed) { disposeMesh(next); return; }
      const bounds = new Box3().setFromObject(next);
      const span = bounds.getSize(new Vector3()).length();
      if (!Number.isFinite(span) || span <= 0) { disposeMesh(next); throw new Error('The Sculta script produced no viewable geometry.'); }
      scale ??= 110 / span;
      next.scale.multiplyScalar(scale);
      next.position.sub(bounds.getCenter(new Vector3()).multiplyScalar(scale));
      if (model) disposeMesh(model);
      model = next;
      scene.add(model);
      resize();
      panel.dataset.scultaRendered = String(++revision);
    },
    dispose() {
      disposed = true;
      cancel?.();
      worker?.terminate();
      observer.disconnect();
      controls.dispose();
      if (model) disposeMesh(model);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
