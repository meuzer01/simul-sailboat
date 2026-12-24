import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { BoatState, RenderContext } from '@/contracts';
import { worldToThree } from '@/core/frame';

/** Cadrage de départ, en mètres : recul et décalage sur tribord par rapport au bateau, hauteurs de la caméra et du point visé. */
export interface ChaseFraming {
  back: number;
  side: number;
  height: number;
  targetHeight: number;
}
const DEFAULT_FRAMING: ChaseFraming = { back: 25, side: 0, height: 10, targetHeight: 2 };
/** Téléphone : plus près et de trois quarts, le bateau entier (mât compris) au milieu d'une image étroite. */
export const PHONE_FRAMING: ChaseFraming = { back: 17, side: -9, height: 8.5, targetHeight: 5 };

/**
 * Caméra orbitale qui suit le bateau : la souris tourne autour / zoome,
 * la cible suit la position du bateau sans imposer d'angle.
 */
export class ChaseCamera {
  private controls: OrbitControls;
  private lastTarget = new THREE.Vector3();

  constructor(private readonly ctx: RenderContext, domElement: HTMLElement, private readonly framing: ChaseFraming = DEFAULT_FRAMING) {
    this.controls = new OrbitControls(ctx.camera, domElement);
    this.controls.enableDamping = true;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 300;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05; // pas sous l'eau
    this.controls.enablePan = false;
  }

  /** Place la caméra derrière le bateau (au démarrage, après une réinitialisation). */
  snapBehind(boat: Readonly<BoatState>): void {
    const p = worldToThree(boat.position, this.framing.targetHeight);
    const back = new THREE.Vector3(Math.sin(boat.heading), 0, -Math.cos(boat.heading)).multiplyScalar(-this.framing.back);
    const side = new THREE.Vector3(Math.cos(boat.heading), 0, Math.sin(boat.heading)).multiplyScalar(this.framing.side);
    this.ctx.camera.position.set(p.x + back.x + side.x, this.framing.height, p.z + back.z + side.z);
    this.lastTarget.set(p.x, p.y, p.z);
    this.controls.target.copy(this.lastTarget);
    this.controls.update();
  }

  /** Coupe la souris de l'orbite (pendant la vue cockpit). */
  setEnabled(on: boolean): void {
    this.controls.enabled = on;
  }

  update(boat: Readonly<BoatState>): void {
    const p = worldToThree(boat.position, this.framing.targetHeight);
    const target = new THREE.Vector3(p.x, p.y, p.z);
    const delta = target.clone().sub(this.lastTarget);
    this.ctx.camera.position.add(delta);
    this.controls.target.copy(target);
    this.lastTarget.copy(target);
    this.controls.update();
  }

  dispose(): void {
    this.controls.dispose();
  }
}
