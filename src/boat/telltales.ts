/**
 * PENONS : brins de laine collés sur la voile, l'élément pédagogique clé.
 * Leur état vient de la physique (SailTelemetry.telltales : 0 = file bien,
 * 1 = perturbé) ; ici on ne fait que l'afficher de façon lisible :
 *   - écoulement sain : le brin file droit vers l'arrière, en frémissant ;
 *   - au vent perturbé (trop choqué / trop lofé) : il se lève et tournoie ;
 *   - sous le vent décroché (trop bordé / trop abattu) : il retombe et s'enroule.
 * Couleurs marines : VERT sur la face tribord, ROUGE sur la face bâbord.
 * Les brins sont ~2× plus grands que nature pour rester visibles de loin.
 */
import * as THREE from 'three';
import { clamp } from '@/core/units';

export const TELLTALE_SEGMENTS = 8;
export const TELLTALE_LENGTH = 0.4;
export const TELLTALE_WIDTH = 0.035;

/** Coordonnées d'un point du brin dans la base locale (t = vers la chute, n = hors de la toile, up = vers le haut). */
export interface TelltaleCoord {
  t: number;
  n: number;
  up: number;
}

/**
 * Forme du brin pour une lecture donnée. `kind` : 'windward' se lève,
 * 'leeward' décroche vers la toile, 'leech' (chute de GV) s'enroule derrière la voile.
 * `phase` décorrèle les brins entre eux.
 */
export function telltaleShape(reading: number, time: number, phase: number, kind: 'windward' | 'leeward' | 'leech', out: TelltaleCoord[]): TelltaleCoord[] {
  const r = clamp(reading, 0, 1);
  const seg = TELLTALE_LENGTH / TELLTALE_SEGMENTS;
  // Direction de départ : angle dans le plan (t, up), et inclinaison hors de la toile.
  const wander = Math.sin(2.1 * time + phase) * 0.6 + Math.sin(5.3 * time + 2 * phase) * 0.4;
  let pitch: number; // + = vers le haut
  let yaw: number; // + = s'écarte de la toile
  if (kind === 'windward') {
    pitch = r * (1.3 + 0.9 * wander);
    yaw = r * 0.5 * Math.abs(wander);
  } else if (kind === 'leeward') {
    pitch = -r * (0.9 + 0.7 * wander);
    yaw = r * (0.4 + 0.6 * Math.abs(wander));
  } else {
    pitch = -r * 0.5 * Math.abs(wander);
    yaw = r * (1.2 + 0.5 * wander); // la chute décroche : le brin passe sous le vent de la voile
  }
  let x = 0;
  let y = 0;
  let z = 0;
  if (!out[0]) out[0] = { t: 0, n: 0, up: 0 };
  out[0].t = 0;
  out[0].n = 0;
  out[0].up = 0;
  for (let k = 1; k <= TELLTALE_SEGMENTS; k++) {
    const f = k / TELLTALE_SEGMENTS;
    // Frémissement permanent, plus fort au bout ; tourbillon quand c'est perturbé.
    const flutter = (0.08 + 0.9 * r) * f * Math.sin(18 * time + 2.2 * k + phase);
    const curl = r * f * 1.4 * Math.sin(6 * time + 0.9 * k + 1.7 * phase);
    const p = pitch + flutter * 0.6 + curl;
    const q = yaw + flutter * 0.5 + (kind === 'windward' ? 0.5 : 0.8) * r * f * Math.cos(4.4 * time + k + phase);
    x += seg * Math.cos(p) * Math.cos(q);
    z += seg * Math.sin(p) * Math.cos(q);
    y += seg * Math.abs(Math.sin(q));
    const pt = out[k] ?? (out[k] = { t: 0, n: 0, up: 0 });
    pt.t = x;
    pt.n = y + 0.01 * f;
    pt.up = z;
  }
  out.length = TELLTALE_SEGMENTS + 1;
  return out;
}

const STBD_COLOR = 0x13a538;
const PORT_COLOR = 0xd7262b;

/** Un brin affiché : un ruban plat mis à jour à chaque image. */
export class TelltaleRibbon {
  readonly mesh: THREE.Mesh;
  private readonly geom = new THREE.BufferGeometry();
  private readonly pos: Float32Array;
  private readonly coords: TelltaleCoord[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly w = new THREE.Vector3();

  constructor(
    /** Face de la voile : +1 = tribord, −1 = bâbord. */
    readonly face: 1 | -1,
    readonly phase: number,
    color?: number,
  ) {
    const n = TELLTALE_SEGMENTS + 1;
    this.pos = new Float32Array(n * 2 * 3);
    this.geom.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const idx: number[] = [];
    for (let k = 0; k < TELLTALE_SEGMENTS; k++) {
      const a = k * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geom.setIndex(idx);
    this.mesh = new THREE.Mesh(
      this.geom,
      new THREE.MeshBasicMaterial({ color: color ?? (face > 0 ? STBD_COLOR : PORT_COLOR), side: THREE.DoubleSide }),
    );
    this.mesh.frustumCulled = false;
  }

  /**
   * Place le brin. `surface(d, out)` donne le point de la toile situé à la
   * distance d (m) en aval du point d'attache, pour que le brin épouse le creux
   * de la voile au lieu de la traverser. `tangent` vers la chute, `normal`
   * sortant de la face du brin, `up` vers la tête (repère local Three du bateau).
   */
  update(
    surface: (d: number, out: THREE.Vector3) => THREE.Vector3,
    tangent: THREE.Vector3,
    normal: THREE.Vector3,
    up: THREE.Vector3,
    reading: number,
    kind: 'windward' | 'leeward' | 'leech',
    time: number,
  ): void {
    telltaleShape(reading, time, this.phase, kind, this.coords);
    const half = TELLTALE_WIDTH / 2;
    for (let k = 0; k <= TELLTALE_SEGMENTS; k++) {
      const c = this.coords[k]!;
      // Le long de la toile pour la composante « vers la chute », puis décollement et montée.
      const along = Math.max(0, c.t);
      const p = surface(along, this.tmp)
        .addScaledVector(tangent, c.t - along)
        .addScaledVector(normal, c.n + 0.015)
        .addScaledVector(up, c.up);
      // Largeur du ruban : perpendiculaire à sa direction et à la toile.
      const next = this.coords[Math.min(k + 1, TELLTALE_SEGMENTS)]!;
      const prev = this.coords[Math.max(k - 1, 0)]!;
      const dir = this.tmp2
        .set(0, 0, 0)
        .addScaledVector(tangent, next.t - prev.t)
        .addScaledVector(normal, next.n - prev.n)
        .addScaledVector(up, next.up - prev.up);
      this.w.crossVectors(dir, normal).normalize().multiplyScalar(half * (1 - 0.4 * (k / TELLTALE_SEGMENTS)));
      if (!Number.isFinite(this.w.x)) this.w.copy(up).multiplyScalar(half);
      const i = k * 6;
      this.pos[i] = p.x + this.w.x;
      this.pos[i + 1] = p.y + this.w.y;
      this.pos[i + 2] = p.z + this.w.z;
      this.pos[i + 3] = p.x - this.w.x;
      this.pos[i + 4] = p.y - this.w.y;
      this.pos[i + 5] = p.z - this.w.z;
    }
    this.geom.attributes.position!.needsUpdate = true;
  }

  dispose(): void {
    this.geom.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
