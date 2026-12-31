/**
 * Commissaires du TOUR DES PONTS (demande de fab, 2026-12-30) : devant chaque place
 * imposée, un petit personnage debout sur le ponton agite un drapeau jaune. Une
 * fois la place faite, il lève un drapeau vert et ne l'agite plus.
 * Visibles seulement pendant cette course.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { worldToThree } from '@/core/frame';
import type { SimState } from '@/sim/state';
import { RACE_PIERS, type RacePier } from '../piers';

const TODO = 0xffd400;
const DONE = 0x2ee66b;
const FLAG_W = 1.5;
const FLAG_H = 1;
const POLE = 2.3;
const COLS = 8;
/** Épaule qui tient le drapeau (m, personnage de 1,80 m tourné vers +Z). */
const SHOULDER = new THREE.Vector3(-0.25, 1.42, 0);
export const ARM = 0.62;

const srgb = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

function part(geo: THREE.BufferGeometry, hex: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.translate(x, y, z);
  const c = srgb(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const NAVY = 0x22344d;
const VEST = 0xff6a1a;
const SKIN = 0xd9a27c;
const WHITE = 0xf5f5f0;

/** Corps debout, regard vers +Z : bottes, pantalon, gilet orange à bande claire, tête et casquette. */
export function bodyGeometry(handOnHip = true): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const k of [-1, 1]) {
    parts.push(part(new THREE.CylinderGeometry(0.085, 0.07, 0.78, 8), NAVY, k * 0.11, 0.47, 0));
    parts.push(part(new THREE.BoxGeometry(0.12, 0.1, 0.28), 0x1c1f22, k * 0.11, 0.05, 0.05));
  }
  parts.push(part(new THREE.CylinderGeometry(0.22, 0.18, 0.62, 10).scale(1, 1, 0.68), VEST, 0, 1.16, 0));
  parts.push(part(new THREE.CylinderGeometry(0.215, 0.21, 0.07, 10).scale(1, 1, 0.7), WHITE, 0, 1.1, 0));
  parts.push(part(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 8), SKIN, 0, 1.5, 0));
  parts.push(part(new THREE.SphereGeometry(0.125, 12, 9), SKIN, 0, 1.64, 0));
  // Casquette et visière.
  parts.push(part(new THREE.SphereGeometry(0.135, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), WHITE, 0, 1.67, 0));
  parts.push(part(new THREE.BoxGeometry(0.18, 0.02, 0.13), WHITE, 0, 1.68, 0.17));
  // L'autre bras, main sur la hanche.
  if (handOnHip) {
    parts.push(part(new THREE.CylinderGeometry(0.05, 0.045, 0.34, 7).rotateZ(0.7), VEST, 0.34, 1.29, 0));
    parts.push(part(new THREE.CylinderGeometry(0.042, 0.038, 0.32, 7).rotateZ(-0.8), SKIN, 0.33, 1.06, 0.02));
  }
  return mergeGeometries(parts)!;
}

/** Hampe tenue à l'origine (le bout dépasse de 25 cm sous la main). */
export const poleGeometry = (length: number, radius = 0.018): THREE.BufferGeometry => part(new THREE.CylinderGeometry(radius, radius, length, 6), 0xe8e2d0, 0, length / 2 - 0.25, 0);

/** Bras levé (origine à l'épaule, vers le haut) et hampe. */
export function armGeometry(pole = POLE): THREE.BufferGeometry {
  return mergeGeometries([
    part(new THREE.CylinderGeometry(0.045, 0.055, ARM * 0.55, 7), VEST, 0, ARM * 0.27, 0),
    part(new THREE.CylinderGeometry(0.036, 0.042, ARM * 0.5, 7), SKIN, 0, ARM * 0.75, 0),
    part(new THREE.SphereGeometry(0.055, 8, 6), SKIN, 0, ARM, 0),
    ...(pole > 0 ? [poleGeometry(pole).translate(0, ARM, 0)] : []),
  ])!;
}

interface Marshal {
  pier: RacePier;
  root: THREE.Group;
  arm: THREE.Group;
  flag: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  phase: number;
}

export class MarshalsView implements SceneOverlay {
  private readonly group = new THREE.Group();
  private readonly marshals: Marshal[] = [];
  private time = 0;

  attach(ctx: RenderContext): void {
    this.group.name = 'commissaires';
    this.group.visible = false;
    const body = bodyGeometry();
    const arm = armGeometry();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    RACE_PIERS.forEach((pier, i) => {
      const { berth } = pier;
      const root = new THREE.Group();
      root.name = `commissaire-${berth.id}`;
      const p = worldToThree(berth.quay.position, berth.quay.level);
      root.position.set(p.x, p.y, p.z);
      // Tourné vers la place (+Z local vers le bateau amarré).
      const to = worldToThree(berth.position, 0);
      root.rotation.y = Math.atan2(to.x - p.x, to.z - p.z);
      const armGroup = new THREE.Group();
      armGroup.position.copy(SHOULDER);
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(FLAG_W, FLAG_H, COLS, 2).translate(FLAG_W / 2, 0, 0),
        new THREE.MeshStandardMaterial({ color: srgb(TODO), roughness: 0.75, side: THREE.DoubleSide, emissive: srgb(TODO), emissiveIntensity: 0.25 }),
      );
      flag.position.y = ARM + POLE - 0.25 - FLAG_H / 2;
      armGroup.add(new THREE.Mesh(arm, mat), flag);
      root.add(new THREE.Mesh(body, mat), armGroup);
      root.traverse((o) => {
        o.castShadow = true;
      });
      this.group.add(root);
      this.marshals.push({ pier, root, arm: armGroup, flag, phase: i * 1.7 });
    });
    ctx.scene.add(this.group);
  }

  update(_boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo): void {
    const r = state.regatta;
    this.group.visible = r?.course === 'ponts';
    if (!r || !this.group.visible) return;
    if (!state.paused) this.time += frame.frameDt;
    for (const m of this.marshals) {
      const done = r.piersDone.includes(m.pier.berth.id);
      const color = done ? DONE : TODO;
      m.flag.material.color.setHex(color, THREE.SRGBColorSpace);
      m.flag.material.emissive.setHex(color, THREE.SRGBColorSpace);
      const t = this.time * 3.2 + m.phase;
      // Grands gestes de gauche à droite ; bras levé, presque immobile, une fois la place faite.
      m.arm.rotation.z = done ? 0.12 + 0.03 * Math.sin(t * 0.4) : 0.1 + 0.62 * Math.sin(t);
      m.arm.rotation.x = done ? 0 : 0.14 * Math.cos(t);
      // Le tissu ondule, plus fort vers le bord libre.
      const pos = m.flag.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k) / FLAG_W;
        pos.setZ(k, 0.16 * x * Math.sin(this.time * 7 + m.phase - x * 5.5));
      }
      pos.needsUpdate = true;
      m.flag.geometry.computeVertexNormals();
    }
  }

  dispose(): void {
    this.group.removeFromParent();
  }
}
