import * as THREE from 'three';
import type { RenderContext, WorldView } from '@/contracts';

/** BOUCHON : ciel uni, lumière, plan d'eau et grille de 100 m pour juger des déplacements. */
export class BasicWorldView implements WorldView {
  private objects: THREE.Object3D[] = [];

  attach({ scene }: RenderContext): void {
    scene.background = new THREE.Color(0xbfd8ea);
    scene.fog = new THREE.Fog(0xbfd8ea, 500, 3000);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x335566, 1.2);
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(200, 400, 100);

    const water = new THREE.Mesh(
      new THREE.CircleGeometry(2000, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x2e6f8e, roughness: 0.4 }),
    );
    const grid = new THREE.GridHelper(4000, 40, 0x86b7cf, 0x86b7cf);
    grid.position.y = 0.02;

    this.objects = [hemi, sun, water, grid];
    scene.add(...this.objects);
  }

  dispose(): void {
    this.objects.forEach((o) => o.removeFromParent());
  }
}
