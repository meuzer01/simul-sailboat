import * as THREE from 'three';
import type { RenderContext } from '@/contracts';

/** Crée renderer, scène et caméra, et gère le redimensionnement. Ordinateur uniquement. */
export function createRenderContext(canvas: HTMLCanvasElement): RenderContext & { dispose(): void } {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  // Plans de coupe adaptés à un lac de quelques km : 0,1 m à 5 km.
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 5000);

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
