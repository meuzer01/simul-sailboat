/**
 * Forme 3D d'une voile à partir de sa forme à plat et de son réglage.
 * Fonctions pures (repère bateau), testées sous Node.
 *
 * La voile est une grille (u, v) : u = 0 au guindant → 1 à la chute, v = 0 en
 * bas → 1 en tête. Chaque « corde » horizontale :
 *   1. part du guindant et va vers la chute (forme à plat) ;
 *   2. se creuse du côté sous le vent (profil de cambrure à creux réglable) ;
 *   3. tourne autour du guindant de l'angle de voile + le vrillage (plus ouvert en tête) ;
 *   4. ondule quand la voile faseye.
 */
import type { BoatVec3, SailPlanform } from '@/contracts';
import { sailPlanformPoint } from '@/contracts';
import { clamp } from '@/core/units';

export interface SailTrim {
  /** Angle de la voile en bas (rad, + = à tribord) : angle de bôme pour la GV. */
  angle: number;
  /**
   * Côté du creux, de −1 (bâbord) à +1 (tribord). Le vent pousse la toile du
   * côté opposé à celui d'où il arrive ; 0 = voile à plat (passage d'un bord à l'autre).
   */
  side: number;
  /** Creux relatif (profondeur / corde) à mi-hauteur. */
  camber: number;
  /** Position du creux (fraction de corde). */
  draftPosition: number;
  /** Ouverture supplémentaire de la corde en tête (rad), vers le côté sous le vent. */
  twist: number;
  /** Faseyement 0..1. */
  luffing: number;
  /** Enroulement (génois) 0..1 : la corde se raccourcit vers l'étai. */
  furl: number;
  /** Temps (s), pour l'animation du faseyement. */
  time: number;
}

/** Ligne de cambrure normalisée (max 1 à `p`), type NACA 4 chiffres. */
export function camberLine(u: number, p: number): number {
  if (u <= 0 || u >= 1) return 0;
  return u < p ? (2 * p * u - u * u) / (p * p) : (1 - 2 * p + 2 * p * u - u * u) / ((1 - p) * (1 - p));
}

/** Répartition verticale du creux : un peu plus plat en bas et en tête. */
export const camberProfile = (v: number): number => 0.62 + 0.38 * Math.sin(Math.PI * clamp(v, 0, 1));

/**
 * Point (u, v) de la voile réglée, en repère bateau. `out` est réutilisé pour
 * éviter les allocations dans la boucle de rendu.
 */
export function sailPoint(p: SailPlanform, trim: SailTrim, u: number, v: number, out: BoatVec3 = { x: 0, y: 0, z: 0 }): BoatVec3 {
  const luff = sailPlanformPoint(p, 0, v);
  const leech = sailPlanformPoint(p, 1, v);
  const keep = 1 - clamp(trim.furl, 0, 1);
  const uu = u * keep;
  const dx = (leech.x - luff.x) * uu;
  const dz = (leech.z - luff.z) * uu;
  const chord = Math.abs(leech.x - luff.x) * keep;

  const luffing = clamp(trim.luffing, 0, 1);
  const depth = trim.camber * camberProfile(v) * chord * camberLine(u, trim.draftPosition) * (1 - 0.8 * luffing);
  let lateral = trim.side * depth;
  if (luffing > 0) {
    // Ondulation qui part du guindant et court vers la chute.
    const w = Math.pow(Math.sin(Math.PI * clamp(u, 0, 1)), 0.7) + 0.35 * u;
    const omega = 9 + 7 * luffing;
    const amp = 0.06 * chord * luffing * (0.6 + 0.4 * luffing);
    lateral += amp * w * Math.sin(omega * trim.time - 7 * u + 2.5 * v) + 0.4 * amp * w * Math.sin(1.7 * omega * trim.time + 11 * u);
  }

  const theta = trim.angle + trim.side * trim.twist * Math.pow(v, 1.3);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  // Rotation autour de la verticale du guindant ; + = la chute part vers tribord.
  out.x = luff.x + dx * c + lateral * s;
  out.y = -dx * s + lateral * c;
  out.z = luff.z + dz;
  return out;
}

/**
 * Côté du creux visé (−1..1) : le vent pousse la toile à l'opposé de la face
 * qu'il frappe. `awa` = angle du vent apparent (+ = vient de tribord),
 * `angle` = angle de voile. Près de 0 la voile est de profil : elle est plate.
 */
export function targetFillSide(awa: number, angle: number): number {
  // Vent (d'où il vient) en repère bateau, et normale « tribord » de la voile.
  const wx = Math.cos(awa);
  const wy = Math.sin(awa);
  const nx = Math.sin(angle);
  const ny = Math.cos(angle);
  return clamp(-(wx * nx + wy * ny) * 4, -1, 1);
}
