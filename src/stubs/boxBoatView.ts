import * as THREE from 'three';
import type { BoatSpecs, BoatState, BoatView, RenderContext } from '@/contracts';
import { bearingToThreeYaw, worldToThree } from '@/core/frame';

/** BOUCHON : coque en boîte, mât, deux voiles planes orientées selon BoatState.sailAngles. */
export class BoxBoatView implements BoatView {
  readonly object = new THREE.Group();
  private heelGroup = new THREE.Group();
  private mainPivot = new THREE.Group();
  private jibPivot = new THREE.Group();

  attach({ scene }: RenderContext, specs: BoatSpecs): void {
    const L = specs.lengthOverall;
    const B = specs.beam;
    const H = specs.mastHeightAboveWater;
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(B, 1, L),
      new THREE.MeshStandardMaterial({ color: 0xf4f4f0 }),
    );
    hull.position.y = 0.3;
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, H, 8),
      new THREE.MeshStandardMaterial({ color: 0x999999 }),
    );
    const mastZ = -L * 0.1; // mât un peu en avant du centre
    mast.position.set(0, H / 2, mastZ);

    const sailMat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    // Voiles : triangles dans le plan YZ, bord d'attaque sur l'axe du pivot, bordure vers +Z (arrière).
    const tri = (foot: number, height: number): THREE.BufferGeometry =>
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, height, 0, 0, 0, foot], 3));
    this.mainPivot.position.set(0, 1.5, mastZ);
    this.mainPivot.add(new THREE.Mesh(tri(L * 0.4, H - 2), sailMat));
    this.jibPivot.position.set(0, 0.9, -L / 2);
    this.jibPivot.add(new THREE.Mesh(tri(L * 0.45, H - 1.5), sailMat));

    this.heelGroup.add(hull, mast, this.mainPivot, this.jibPivot);
    this.object.add(this.heelGroup);
    scene.add(this.object);
  }

  update(boat: Readonly<BoatState>): void {
    const p = worldToThree(boat.position);
    this.object.position.set(p.x, p.y, p.z);
    this.object.rotation.y = bearingToThreeYaw(boat.heading);
    // Gîte + sur tribord : rotation autour de l'axe avant (-Z) ; tribord = +X local.
    this.heelGroup.rotation.z = -boat.heel;
    // Angle de voile + = tribord : une rotation Y positive porte la bordure (+Z, arrière) vers +X (tribord).
    this.mainPivot.rotation.y = boat.sailAngles.main;
    this.jibPivot.rotation.y = boat.sailAngles.jib;
  }

  dispose(): void {
    this.object.removeFromParent();
  }
}
