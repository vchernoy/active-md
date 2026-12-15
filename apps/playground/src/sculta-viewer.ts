import { loadSculta } from 'sculta-3d/edge';
import wasmUrl from 'sculta-3d/sculta.wasm?url&no-inline';
import {
  AmbientLight, Box3, Color, DirectionalLight, Group, Mesh, MeshStandardMaterial,
  PerspectiveCamera, Scene, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import type { Geometry } from './sculta-models';

let engine: ReturnType<typeof loadSculta> | undefined;

export async function createScultaViewer(panel: HTMLElement, label: string) {
  const sculta = await (engine ??= loadSculta(fetch(wasmUrl)).catch(error => {
    engine = undefined;
    throw error;
  }));
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.setAttribute('aria-label', `${label} in 3D`);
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
  controls.minDistance = 65;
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

  const loader = new OBJLoader();
  let model: Group | undefined;
  const disposeMesh = (root: Group) => {
    root.traverse(object => {
      if (!(object instanceof Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) material.dispose();
    });
    root.removeFromParent();
  };

  return {
    update(geometry: Geometry) {
      const session = sculta.createSession();
      const next = new Group();
      try {
        session.eval(geometry.script, { strict: true });
        for (const { name, color } of geometry.parts) {
          const part = loader.parse(new TextDecoder().decode(session.exportBytes('obj', { part: name })));
          next.add(part);
          part.traverse(object => {
            if (!(object instanceof Mesh)) return;
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            for (const material of materials) material.dispose();
            object.material = new MeshStandardMaterial({ color, roughness: 0.45, flatShading: true });
          });
        }
        next.rotation.x = -Math.PI / 2;
        if (new Box3().setFromObject(next).isEmpty()) throw new Error('The model has no mesh');
      } catch (error) {
        disposeMesh(next);
        throw error;
      } finally {
        session.free();
      }
      if (model) disposeMesh(model);
      model = next;
      scene.add(model);
      resize();
    },
    dispose() {
      observer.disconnect();
      controls.dispose();
      if (model) disposeMesh(model);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
