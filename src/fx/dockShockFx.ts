/**
 * Choc à quai sans naufrage (demande de fab) : une petite gerbe et quelques
 * éclats de bois et de coque qui giclent, retombent et flottent un moment.
 */
import * as THREE from 'three';
import type { BoatState, CollisionEvent, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { worldToThree } from '@/core/frame';
import { clamp } from '@/core/units';
import type { SimState } from '@/sim/state';

const CHIPS = 14;
const DROPS = 40;
/** Durée de vie des éclats sur l'eau (s). */
const LIFE = 14;
const COLORS = [0x9a7350, 0xf2f2ee, 0x8a6a45, 0x9a7350, 0xe9e6df];

interface Bit {
  p: THREE.Vector3;
  v: THREE.Vector3;
  size: THREE.Vector3;
  spin: number;
  afloat: boolean;
  drop: boolean;
}

export class DockShockFx implements SceneOverlay {
  private readonly mesh: THREE.InstancedMesh;
  private bits: Bit[] = [];
  private current: CollisionEvent | null = null;
  private last = 0;
  private readonly pose = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.8 }), CHIPS + DROPS);
    this.mesh.name = 'choc-a-quai';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  attach(ctx: RenderContext): void {
    ctx.scene.add(this.mesh);
  }

  update(_boat: Readonly<BoatState>, state: Readonly<SimState>, _frame: FrameInfo): void {
    const ev = state.lastCollision;
    if (ev !== this.current) {
      this.current = ev;
      if (ev?.outcome === 'choc') this.burst(ev);
    }
    if (!this.bits.length || !this.current) return;
    const age = state.simTime - this.current.simTime;
    const dt = clamp(age - this.last, 0, 0.1);
    this.last = age;
    if (age > LIFE) return this.reset();
    const fade = clamp((LIFE - age) / 2, 0, 1);
    this.bits.forEach((b, i) => {
      if (!b.afloat) {
        b.v.y -= 9.81 * dt;
        b.p.addScaledVector(b.v, dt);
        if (b.p.y <= 0.02 && b.v.y < 0) {
          b.afloat = true;
          b.v.multiplyScalar(0.2).setY(0);
          b.p.y = 0.02;
          if (b.drop) b.size.setScalar(0);
        }
      } else {
        b.v.multiplyScalar(Math.exp(-0.4 * dt));
        b.p.addScaledVector(b.v, dt);
      }
      const tumble = b.afloat ? 0 : b.spin * age;
      this.pose.position.copy(b.p);
      this.pose.rotation.set(tumble, b.spin, tumble * 0.6);
      this.pose.scale.copy(b.size).multiplyScalar(Math.max(1e-4, fade));
      this.pose.updateMatrix();
      this.mesh.setMatrixAt(i, this.pose.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  reset(): void {
    this.bits = [];
    this.mesh.count = 0;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  private burst(ev: CollisionEvent): void {
    const at = worldToThree(ev.point, 0);
    const force = clamp(ev.speedKnots / 1.5, 0.3, 1);
    const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
    this.bits = Array.from({ length: CHIPS + DROPS }, (_, i) => {
      const drop = i >= CHIPS;
      const a = rnd(0, Math.PI * 2);
      const out = rnd(0.5, 2.6) * (0.5 + force / 2);
      this.mesh.setColorAt(i, this.color.setHex(drop ? 0xf4fbff : COLORS[i % COLORS.length]!));
      return {
        p: new THREE.Vector3(at.x + rnd(-0.3, 0.3), rnd(0.3, 0.7), at.z + rnd(-0.3, 0.3)),
        v: new THREE.Vector3(Math.cos(a) * out, rnd(1.5, 4) * (0.5 + force / 2), Math.sin(a) * out),
        size: drop ? new THREE.Vector3().setScalar(rnd(0.03, 0.08)) : new THREE.Vector3(rnd(0.05, 0.12), 0.03, rnd(0.15, 0.55)),
        spin: rnd(-8, 8),
        afloat: false,
        drop,
      };
    });
    this.last = 0;
    this.mesh.count = this.bits.length;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
