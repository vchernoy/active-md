import { loadSculta } from 'sculta-3d/edge';
import wasmUrl from 'sculta-3d/sculta.wasm?url&no-inline';
import {
  AmbientLight, Box3, Color, DirectionalLight, Group, Mesh, MeshStandardMaterial,
  PerspectiveCamera, Scene, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';

let engine: ReturnType<typeof loadSculta> | undefined;

export async function createPlateViewer(panel: HTMLElement) {
  const sculta = await (engine ??= loadSculta(fetch(wasmUrl)).catch(error => {
    engine = undefined;
    throw error;
  }));
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.setAttribute('aria-label', 'Mounting plate in 3D');
  renderer.domElement.setAttribute('role', 'img');
  panel.append(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color('#e4edf7');
  scene.add(new AmbientLight(0xffffff, 1.6));
  const key = new DirectionalLight(0xffffff, 3);
  key.position.set(1, 2, 3);
  scene.add(key);
  const camera = new PerspectiveCamera(42, 1, 0.1, 2000);
  camera.position.set(170, 150, 220);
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
  const material = new MeshStandardMaterial({ color: '#327899', roughness: 0.45, flatShading: true });
  let plate: Group | undefined;
  const removePlate = () => {
    if (!plate) return;
    scene.remove(plate);
    plate.traverse(object => { if (object instanceof Mesh) object.geometry.dispose(); });
  };

  return {
    update(length: number, width: number, thickness: number, diameter: number, offset: number) {
      const session = sculta.createSession();
      let next: Group;
      try {
        session.eval(`part = box(${length}, ${width}, ${thickness}) | cut(cyl(${diameter / 2}, ${thickness * 2}), at=[(-${offset},0,0),(${offset},0,0)])`, { strict: true });
        next = loader.parse(new TextDecoder().decode(session.exportBytes('obj')));
      } finally {
        session.free();
      }
      next.rotation.x = -Math.PI / 2;
      next.updateMatrixWorld(true);
      const bounds = new Box3().setFromObject(next);
      if (bounds.isEmpty()) throw new Error('The mounting plate has no mesh');
      next.traverse(object => {
        if (object instanceof Mesh) {
          if (!Array.isArray(object.material)) object.material.dispose();
          object.material = material;
        }
      });
      removePlate();
      plate = next;
      scene.add(plate);
      resize();
    },
    dispose() {
      observer.disconnect();
      controls.dispose();
      removePlate();
      material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
