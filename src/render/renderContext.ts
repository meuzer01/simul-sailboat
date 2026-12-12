import * as THREE from 'three';
import type { RenderContext } from '@/contracts';

/** Crée renderer, scène et caméra, et gère le redimensionnement. Ordinateur uniquement. */
export function createRenderContext(canvas: HTMLCanvasElement): RenderContext & { dispose(): void } {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // Ombres portées du soleil (réglées par le lot Univers, utilisées par le voilier).
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  // Plans de coupe : le lac fait 7 km du nord au sud et l'horizon est plus loin.
  // near = 0,5 m garde assez de précision de profondeur au ras de la rive lointaine.
  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 12000);

  const resize = (): void => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  return {
    scene,
    camera,
    renderer,
    dispose() {
      window.removeEventListener('resize', resize);
      renderer.dispose();
    },
  };
}
