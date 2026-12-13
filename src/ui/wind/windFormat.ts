/**
 * Mise en forme du vent pour l'interface : points cardinaux, échelle de
 * Beaufort, conversion d'un angle d'écran en direction compas.
 * Fonctions pures (testées sans DOM).
 */
import type { MetersPerSecond, Radians } from '@/core/units';
import { msToKnots, radToDeg, wrapAngle2Pi, degToRad } from '@/core/units';

/** Rose des vents à 16 points, dans l'ordre horaire depuis le Nord. */
export const CARDINAL_16 = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO',
] as const;

/** Nom en toutes lettres des 8 directions principales (pour les phrases). */
const CARDINAL_8_NAME = [
  'Nord', 'Nord-Est', 'Est', 'Sud-Est', 'Sud', 'Sud-Ouest', 'Ouest', 'Nord-Ouest',
] as const;

/** Point cardinal (16 points) le plus proche d'une direction compas. */
export function cardinal16(from: Radians): string {
  const i = Math.round(radToDeg(wrapAngle2Pi(from)) / 22.5) % 16;
  return CARDINAL_16[i] ?? 'N';
}

/** Nom des 8 directions principales : « Nord », « Sud-Ouest »… */
export function cardinal8Name(from: Radians): string {
  const i = Math.round(radToDeg(wrapAngle2Pi(from)) / 45) % 8;
  return CARDINAL_8_NAME[i] ?? 'Nord';
}

/** « du Nord », « d’Est », « du Sud-Ouest »… (vent qui vient de cette direction). */
export function fromName(from: Radians): string {
  const n = cardinal8Name(from);
  return /^[EO]/.test(n) ? `d’${n}` : `du ${n}`;
}

/** Direction en degrés entiers [0, 360[, formatée sur 3 chiffres : « 005° ». */
export function formatBearing(from: Radians): string {
  const d = Math.round(radToDeg(wrapAngle2Pi(from))) % 360;
  return `${String(d).padStart(3, '0')}°`;
}

/** Bornes hautes (nœuds, exclues) des forces Beaufort 0 à 11 ; au-delà : 12. */
const BEAUFORT_KNOTS = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64];
const BEAUFORT_LABEL = [
  'calme', 'très légère brise', 'légère brise', 'petite brise', 'jolie brise',
  'bonne brise', 'vent frais', 'grand frais', 'coup de vent', 'fort coup de vent',
  'tempête', 'violente tempête', 'ouragan',
] as const;

/** Force Beaufort (0 à 12) d'une vitesse de vent. */
export function beaufort(speed: MetersPerSecond): number {
  const kn = msToKnots(Math.max(0, speed));
  const i = BEAUFORT_KNOTS.findIndex((max) => kn < max);
  return i === -1 ? 12 : i;
}

export function beaufortLabel(force: number): string {
  return BEAUFORT_LABEL[Math.max(0, Math.min(12, Math.round(force)))] ?? '';
}

/**
 * Direction compas désignée par un point de l'écran autour du centre du cadran
 * (écran : x vers la droite, y vers le BAS ; Nord en haut du cadran).
 */
export function screenPointToBearing(dx: number, dy: number): Radians {
  return wrapAngle2Pi(Math.atan2(dx, -dy));
}

/** Arrondit une direction au pas donné (en degrés). */
export function snapBearing(from: Radians, stepDeg: number): Radians {
  const step = degToRad(stepDeg);
  return wrapAngle2Pi(Math.round(from / step) * step);
}
