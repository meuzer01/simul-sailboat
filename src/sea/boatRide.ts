/**
 * Un voilier dans les vagues : il monte, tangue et roule avec l'eau sous lui, avec
 * l'inertie d'une coque. Quand l'étrave retombe dans la vague suivante, elle ENFOURNE :
 * `slam` donne la force du choc (gerbe et bruit). Image seulement : la marche du
 * bateau (physique) ne change pas. Logique pure, testée.
 */
import { clamp, type Meters, type Radians, type Seconds } from '@/core/units';

/** Points où l'on lit l'eau : étrave, arrière (m devant / derrière le milieu), côtés. */
const REACH = 3.3;
const SIDE = 1.1;
/** Étrave à la flottaison (m devant le centre). */
export const BOW = 3.7;
/** Ressorts : pulsation (rad/s) et amortissement. Le tangage est peu amorti : le nez dépasse la vague. */
const HEAVE = { w: 6.5, z: 0.55 };
const PITCH = { w: 5.2, z: 0.3 };
const ROLL = { w: 3.2, z: 0.5 };
/** Vitesse d'enfoncement de l'étrave (m/s) où commence le choc, et où il est maximal. */
const SLAM_FROM = 0.75;
const SLAM_FULL = 2.6;
const SLAM_REST: Seconds = 0.55;

export class BoatRide {
  heave: Meters = 0;
  /** + = étrave vers le haut. */
  pitch: Radians = 0;
  /** + = vers tribord, s'ajoute à la gîte. */
  roll: Radians = 0;
  /** De combien l'étrave est plongée dans la vague (m). */
  bowDepth: Meters = 0;
  private vHeave = 0;
  private vPitch = 0;
  private vRoll = 0;
  private rest = 0;

  /**
   * Avance d'une image. `water(avant, tribord)` = hauteur de l'eau dans le repère du bateau.
   * Renvoie la force du choc de l'étrave (0 = rien, 1 = maximum).
   */
  step(dt: Seconds, water: (fwd: Meters, stbd: Meters) => Meters): number {
    const h = clamp(dt, 0, 0.1);
    if (h === 0) return 0;
    const bow = water(REACH, 0);
    const stern = water(-REACH, 0);
    const heave = (bow + stern + 2 * water(0, 0)) / 4;
    const pitch = Math.atan((bow - stern) / (2 * REACH));
    const roll = 0.45 * Math.atan((water(0, -SIDE) - water(0, SIDE)) / (2 * SIDE));
    const before = this.bowDepth;
    const n = Math.ceil(h / 0.02);
    for (let i = 0; i < n; i++) {
      const s = h / n;
      this.vHeave += (HEAVE.w ** 2 * (heave - this.heave) - 2 * HEAVE.z * HEAVE.w * this.vHeave) * s;
      this.vPitch += (PITCH.w ** 2 * (pitch - this.pitch) - 2 * PITCH.z * PITCH.w * this.vPitch) * s;
      this.vRoll += (ROLL.w ** 2 * (roll - this.roll) - 2 * ROLL.z * ROLL.w * this.vRoll) * s;
      this.heave += this.vHeave * s;
      this.pitch += this.vPitch * s;
      this.roll += this.vRoll * s;
    }
    this.bowDepth = water(BOW, 0) - (this.heave + BOW * Math.sin(this.pitch));
    this.rest -= h;
    const rate = (this.bowDepth - before) / h;
    if (this.rest > 0 || this.bowDepth < 0.08 || rate < SLAM_FROM) return 0;
    this.rest = SLAM_REST;
    return clamp(0.25 + (0.75 * (rate - SLAM_FROM)) / (SLAM_FULL - SLAM_FROM), 0, 1);
  }

  reset(): void {
    this.heave = this.pitch = this.roll = this.bowDepth = this.vHeave = this.vPitch = this.vRoll = this.rest = 0;
  }
}
