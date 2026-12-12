/**
 * Bouées (balisage des zones, corps-morts, marque d'entrée du port), qui
 * dansent doucement sur le clapot.
 */
import * as THREE from 'three';
import type { Buoy, BuoyKind } from '@/contracts';

const STYLE: Record<BuoyKind, { color: number; geometry: () => THREE.BufferGeometry }> = {
  jaune: { color: 0xf2c200, geometry: () => new THREE.SphereGeometry(0.5, 12, 8) },
  mouillage: { color: 0xf4f4f4, geometry: () => new THREE.SphereGeometry(0.4, 10, 6) },
  babord: { color: 0xc62828, geometry: () => new THREE.CylinderGeometry(0.45, 0.55, 1.6, 10).translate(0, 0.5, 0) },
  tribord: { color: 0x1f8a3b, geometry: () => new THREE.ConeGeometry(0.6, 1.6, 10).translate(0, 0.5, 0) },
};

export class Buoys3d {
  readonly group = new THREE.Group();
  private readonly sets: { mesh: THREE.InstancedMesh; buoys: Buoy[] }[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly pos = new THREE.Vector3();

  constructor(buoys: readonly Buoy[]) {
    this.group.name = 'bouees';
    for (const kind of Object.keys(STYLE) as BuoyKind[]) {
      const list = buoys.filter((b) => b.kind === kind);
      if (list.length === 0) continue;
      const style = STYLE[kind];
      const mesh = new THREE.InstancedMesh(
        style.geometry(),
        new THREE.MeshStandardMaterial({ color: new THREE.Color().setHex(style.color, THREE.SRGBColorSpace), roughness: 0.45 }),
        list.length,
      );
      mesh.name = `bouees-${kind}`;
      mesh.castShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.sets.push({ mesh, buoys: list });
      this.group.add(mesh);
    }
    this.update(0);
    for (const s of this.sets) s.mesh.computeBoundingSphere();
  }

  update(time: number): void {
    for (const { mesh, buoys } of this.sets) {
      buoys.forEach((b, i) => {
        const ph = b.position.x * 0.13 + b.position.y * 0.07;
        this.e.set(Math.sin(time * 1.3 + ph) * 0.12, 0, Math.cos(time * 1.1 + ph) * 0.12);
        this.q.setFromEuler(this.e);
        this.pos.set(b.position.x, 0.12 + Math.sin(time * 1.7 + ph) * 0.06, -b.position.y);
        this.m.compose(this.pos, this.q, this.one);
        mesh.setMatrixAt(i, this.m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const { mesh } of this.sets) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
}
