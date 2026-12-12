/**
 * Une voile affichée : maillage déformable + penons.
 */
import * as THREE from 'three';
import type { BoatVec3, SailPlanform, TelltaleReading } from '@/contracts';
import { sailPlanformPoint } from '@/contracts';
import { fromBoat } from './coords';
import { sailMaterial } from './materials';
import { sailPoint, type SailTrim } from './sailShape';
import { TelltaleRibbon } from './telltales';

/** Emplacement d'un penon : une paire (une par face) ou un brin de chute de GV. */
export interface TelltaleSpot {
  u: number;
  v: number;
  kind: 'pair' | 'leech';
}

interface PlacedTelltale {
  spot: TelltaleSpot;
  ribbons: TelltaleRibbon[];
}

const COLS = 18;
const ROWS = 22;

export class SailView {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private readonly geom = new THREE.BufferGeometry();
  private readonly pos: Float32Array;
  private readonly telltales: PlacedTelltale[] = [];
  private readonly telltaleGroup = new THREE.Group();
  private readonly bp: BoatVec3 = { x: 0, y: 0, z: 0 };
  private readonly a = new THREE.Vector3();
  private readonly t = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly q1 = new THREE.Vector3();
  private readonly q2 = new THREE.Vector3();

  constructor(
    /** Forme à plat actuelle (remplacée quand on prend un ris : voir First265View). */
    public planform: SailPlanform,
    options: { uvStrip: boolean; telltales: TelltaleSpot[] },
  ) {
    const count = (COLS + 1) * (ROWS + 1);
    this.pos = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const idx: number[] = [];
    for (let j = 0; j <= ROWS; j++) {
      for (let i = 0; i <= COLS; i++) {
        const k = j * (COLS + 1) + i;
        uv[k * 2] = i / COLS;
        uv[k * 2 + 1] = j / ROWS;
        if (i < COLS && j < ROWS) {
          const b = k + 1;
          const d = k + COLS + 1;
          idx.push(k, b, d, b, d + 1, d);
        }
      }
    }
    this.geom.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geom.setAttribute('sailuv', new THREE.BufferAttribute(uv, 2));
    this.geom.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geom, sailMaterial(options.uvStrip));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.group.add(this.mesh, this.telltaleGroup);

    let phase = 0.7;
    for (const spot of options.telltales) {
      const ribbons =
        spot.kind === 'pair'
          ? [new TelltaleRibbon(1, (phase += 1.9)), new TelltaleRibbon(-1, (phase += 2.3))]
          : [new TelltaleRibbon(1, (phase += 1.3), 0xf08a00)];
      ribbons.forEach((r) => this.telltaleGroup.add(r.mesh));
      this.telltales.push({ spot, ribbons });
    }
  }

  /** Point (u, v) de la voile réglée, en coordonnées locales Three du bateau. */
  point(trim: SailTrim, u: number, v: number, out = new THREE.Vector3()): THREE.Vector3 {
    return fromBoat(sailPoint(this.planform, trim, u, v, this.bp), out);
  }

  /**
   * Point (u, v) de la voile réglée décalé de `offset` mètres perpendiculairement
   * à la bordure (+ = face tribord), en coordonnées locales Three : pour dessiner
   * sur la toile (bandes de ris) sans se confondre avec elle.
   */
  offsetPoint(trim: SailTrim, u: number, v: number, offset: number, out = new THREE.Vector3()): THREE.Vector3 {
    const p = sailPoint(this.planform, trim, u, v, this.bp);
    p.x += offset * Math.sin(trim.angle);
    p.y += offset * Math.cos(trim.angle);
    return fromBoat(p, out);
  }

  update(trim: SailTrim, readings: Readonly<TelltaleReading>, showTelltales: boolean): void {
    for (let j = 0; j <= ROWS; j++) {
      for (let i = 0; i <= COLS; i++) {
        sailPoint(this.planform, trim, i / COLS, j / ROWS, this.bp);
        const k = (j * (COLS + 1) + i) * 3;
        this.pos[k] = this.bp.y;
        this.pos[k + 1] = this.bp.z;
        this.pos[k + 2] = -this.bp.x;
      }
    }
    this.geom.attributes.position!.needsUpdate = true;
    this.geom.computeVertexNormals();

    this.telltaleGroup.visible = showTelltales;
    if (showTelltales) this.updateTelltales(trim, readings);
  }

  private updateTelltales(trim: SailTrim, readings: Readonly<TelltaleReading>): void {
    // Normale de référence « face tribord » de la voile : (sin θ, cos θ) en repère bateau.
    const theta = trim.angle;
    const refX = Math.cos(theta); // Three X = tribord
    const refZ = -Math.sin(theta); // Three Z = −avant
    const leeSign = trim.side >= 0 ? 1 : -1;
    for (const { spot, ribbons } of this.telltales) {
      const { u, v } = spot;
      const du = 0.03;
      const dv = 0.03;
      this.point(trim, u, v, this.a);
      this.point(trim, Math.min(1, u + du), v, this.q1);
      this.point(trim, Math.max(0, u - du), v, this.q2);
      this.t.subVectors(this.q1, this.q2).normalize();
      this.point(trim, u, Math.min(1, v + dv), this.q1);
      this.point(trim, u, Math.max(0, v - dv), this.q2);
      this.up.subVectors(this.q1, this.q2).normalize();
      this.n.crossVectors(this.t, this.up).normalize();
      if (this.n.x * refX + this.n.z * refZ < 0) this.n.negate();
      // `up` perpendiculaire à la corde, pour un brin bien à plat.
      this.up.crossVectors(this.n, this.t).normalize();
      // Point de la toile à d mètres en aval (au-delà de la chute : prolongement rectiligne).
      const chord = Math.max(0.2, this.chordAt(v) * (1 - trim.furl));
      const surface = (d: number, out: THREE.Vector3): THREE.Vector3 => {
        const uu = u + d / chord;
        if (uu <= 1) return this.point(trim, uu, v, out);
        return this.point(trim, 1, v, out).addScaledVector(this.t, (uu - 1) * chord);
      };
      for (const r of ribbons) {
        if (spot.kind === 'leech') {
          // Le brin de chute pend derrière la voile, du côté sous le vent.
          this.q1.copy(this.n).multiplyScalar(leeSign);
          r.update(surface, this.t, this.q1, this.up, readings.leeward, 'leech', trim.time);
        } else {
          const leeward = r.face === leeSign;
          this.q1.copy(this.n).multiplyScalar(r.face);
          r.update(surface, this.t, this.q1, this.up, leeward ? readings.leeward : readings.windward, leeward ? 'leeward' : 'windward', trim.time);
        }
      }
    }
  }

  /** Longueur de corde à plat à la hauteur relative v. */
  private chordAt(v: number): number {
    const a = sailPlanformPoint(this.planform, 0, v);
    const b = sailPlanformPoint(this.planform, 1, v);
    return Math.hypot(b.x - a.x, b.z - a.z);
  }

  dispose(): void {
    this.geom.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.telltales.forEach((t) => t.ribbons.forEach((r) => r.dispose()));
  }
}
