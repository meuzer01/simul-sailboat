/**
 * Bouées (balisage des zones, corps-morts, marque d'entrée du port, parcours
 * de régate), qui dansent doucement sur le clapot.
 */
import * as THREE from 'three';
import { stormSea } from '@/sea/stormSea';
import type { Buoy, BuoyKind } from '@/contracts';
import type { Vec2 } from '@/core/frame';
import { REGATTA_MARK_SIZE } from '../features';
import { createBuoyFoam } from '@/fx/buoyFoam';

/** Pyramide gonflable de régate, rose vif, « Mesnil » sur chaque face. */
function regattaGeometry(): THREE.BufferGeometry {
  const { height, baseRadius } = REGATTA_MARK_SIZE;
  // Pyramide à 4 faces, arêtes adoucies par des normales lissées (aspect gonflable).
  const g = new THREE.ConeGeometry(baseRadius, height, 4, 6, false).translate(0, height / 2 - 0.25, 0);
  g.computeVertexNormals();
  return g;
}

function regattaMaterial(): THREE.Material {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#ff2f8e';
  c.fillRect(0, 0, W, H);
  // Liseré plus sombre à la ligne de flottaison.
  c.fillStyle = '#c81c6c';
  c.fillRect(0, H * 0.94, W, H * 0.06);
  c.fillStyle = '#ffffff';
  c.font = `bold ${Math.round(H * 0.1)}px sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  // Une inscription au centre de chaque face (u = 0,125 + k/4), vers 1,8 m de haut ;
  // resserrée en largeur car la face est plus étroite que la texture ne le suppose.
  for (let k = 0; k < 4; k++) {
    c.save();
    c.translate(W * (0.125 + k * 0.25), H * (1 - 0.3));
    c.scale(0.75, 1);
    c.fillText('Mesnil', 0, 0);
    c.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
}

const STYLE: Record<Exclude<BuoyKind, 'regate'>, { color: number; geometry: () => THREE.BufferGeometry }> = {
  jaune: { color: 0xf2c200, geometry: () => new THREE.SphereGeometry(0.5, 12, 8) },
  mouillage: { color: 0xf4f4f4, geometry: () => new THREE.SphereGeometry(0.4, 10, 6) },
  babord: { color: 0xc62828, geometry: () => new THREE.CylinderGeometry(0.45, 0.55, 1.6, 10).translate(0, 0.5, 0) },
  tribord: { color: 0x1f8a3b, geometry: () => new THREE.ConeGeometry(0.6, 1.6, 10).translate(0, 0.5, 0) },
};

/** Bouées de régate affichables à la fois. */
const RACE_CAPACITY = 12;

export class Buoys3d {
  readonly group = new THREE.Group();
  private readonly sets: { mesh: THREE.InstancedMesh; buoys: Buoy[]; sway: number }[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly pos = new THREE.Vector3();
  /** Écume au pied des bouées de régate (sinon elles semblent flotter en l'air). */
  private foam: { mesh: THREE.InstancedMesh; material: THREE.ShaderMaterial } | null = null;

  /** Bouées de régate affichées (elles changent avec le type de régate). */
  private race: readonly Vec2[] | null = null;

  /** Place les bouées roses de régate (RACE_CAPACITY au plus) et leur écume. */
  setRaceBuoys(positions: readonly Vec2[]): void {
    const set = this.sets.find((s) => s.mesh.name === 'bouees-regate');
    if (positions === this.race || !set || !this.foam) return;
    this.race = positions;
    set.buoys = positions.slice(0, RACE_CAPACITY).map((position) => ({ position, kind: 'regate' }));
    set.mesh.count = this.foam.mesh.count = set.buoys.length;
    set.buoys.forEach((b, i) => {
      // Même cap que la bouée, sans roulis : l'écume reste à plat sur l'eau.
      const ph = b.position.x * 0.13 + b.position.y * 0.07;
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ph);
      this.pos.set(b.position.x, 0.03, -b.position.y);
      this.m.compose(this.pos, this.q, this.one);
      this.foam!.mesh.setMatrixAt(i, this.m);
    });
    this.foam.mesh.instanceMatrix.needsUpdate = true;
  }

  constructor(buoys: readonly Buoy[]) {
    this.group.name = 'bouees';
    for (const kind of [...Object.keys(STYLE), 'regate'] as BuoyKind[]) {
      const list = buoys.filter((b) => b.kind === kind);
      if (list.length === 0) continue;
      const regatta = kind === 'regate';
      const mesh = regatta
        ? new THREE.InstancedMesh(regattaGeometry(), regattaMaterial(), RACE_CAPACITY)
        : new THREE.InstancedMesh(
            STYLE[kind].geometry(),
            new THREE.MeshStandardMaterial({ color: new THREE.Color().setHex(STYLE[kind].color, THREE.SRGBColorSpace), roughness: 0.45 }),
            list.length,
          );
      mesh.name = `bouees-${kind}`;
      mesh.castShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Les grosses bouées de régate roulent beaucoup moins que les petites.
      this.sets.push({ mesh, buoys: list, sway: regatta ? 0.25 : 1 });
      this.group.add(mesh);
      if (regatta) {
        // Rayon des coins de la base à la flottaison (le cône est enfoncé de 0,25 − 0,12 m).
        const r = REGATTA_MARK_SIZE.baseRadius * (1 - 0.13 / REGATTA_MARK_SIZE.height);
        this.foam = createBuoyFoam(RACE_CAPACITY, r);
        // Elles changent de place selon la régate : toujours dessinées, sans tri par la vue.
        mesh.frustumCulled = false;
        this.setRaceBuoys(list.map((b) => b.position));
        this.group.add(this.foam.mesh);
      }
    }
    this.update(0);
    for (const s of this.sets) s.mesh.computeBoundingSphere();
  }

  update(time: number): void {
    for (const { mesh, buoys, sway } of this.sets) {
      buoys.forEach((b, i) => {
        const ph = b.position.x * 0.13 + b.position.y * 0.07;
        this.e.set(Math.sin(time * 1.3 + ph) * 0.12 * sway, ph, Math.cos(time * 1.1 + ph) * 0.12 * sway);
        this.q.setFromEuler(this.e);
        this.pos.set(b.position.x, 0.12 + Math.sin(time * 1.7 + ph) * 0.06 * sway + stormSea.height(b.position.x, -b.position.y), -b.position.y);
        this.m.compose(this.pos, this.q, this.one);
        mesh.setMatrixAt(i, this.m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.foam) this.foam.material.uniforms.uTime!.value = time;
  }

  dispose(): void {
    if (this.foam) {
      this.foam.mesh.geometry.dispose();
      this.foam.material.dispose();
    }
    for (const { mesh } of this.sets) {
      mesh.geometry.dispose();
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  }
}
