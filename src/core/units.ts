/**
 * Unités et conventions du simulateur.
 *
 * RÈGLE : tout ce qui circule entre modules est en SI et en radians.
 * Les conversions (nœuds, km/h, degrés) ne se font qu'à l'affichage (UI,
 * pédagogie) ou à la saisie, via les fonctions de ce fichier.
 *
 * Les alias ci-dessous sont de simples `number` : ils documentent l'unité
 * attendue dans les signatures sans alourdir le code.
 */

/** Distance, mètres. */
export type Meters = number;
/** Vitesse, mètres par seconde. */
export type MetersPerSecond = number;
/** Accélération, m/s². */
export type MetersPerSecond2 = number;
/** Angle, radians. */
export type Radians = number;
/** Vitesse angulaire, rad/s. */
export type RadiansPerSecond = number;
/** Temps, secondes. */
export type Seconds = number;
/** Masse, kilogrammes. */
export type Kilograms = number;
/** Force, newtons. */
export type Newtons = number;
/** Moment, newton-mètres. */
export type NewtonMeters = number;
/** Surface, m². */
export type SquareMeters = number;
/** Valeur normalisée dans [0, 1]. */
export type Ratio = number;

export const KMH_TO_MS = 1000 / 3600;
export const KNOT_TO_MS = 1852 / 3600;
export const DEG_TO_RAD = Math.PI / 180;
export const TWO_PI = Math.PI * 2;

/** Masse volumique de l'air (kg/m³, 15 °C). */
export const AIR_DENSITY = 1.225;
/** Masse volumique de l'eau douce (kg/m³) : le lac n'est pas salé. */
export const FRESH_WATER_DENSITY = 1000;
export const GRAVITY: MetersPerSecond2 = 9.81;

export const kmhToMs = (kmh: number): MetersPerSecond => kmh * KMH_TO_MS;
export const msToKmh = (ms: MetersPerSecond): number => ms / KMH_TO_MS;
export const knotsToMs = (kn: number): MetersPerSecond => kn * KNOT_TO_MS;
export const msToKnots = (ms: MetersPerSecond): number => ms / KNOT_TO_MS;
export const degToRad = (deg: number): Radians => deg * DEG_TO_RAD;
export const radToDeg = (rad: Radians): number => rad / DEG_TO_RAD;

/** Ramène un angle dans [0, 2π[. Pour les caps et directions. */
export function wrapAngle2Pi(a: Radians): Radians {
  const r = a % TWO_PI;
  return r < 0 ? r + TWO_PI : r;
}

/** Ramène un angle dans ]-π, π]. Pour les écarts d'angle (bâbord < 0 < tribord). */
export function wrapAnglePi(a: Radians): Radians {
  let r = wrapAngle2Pi(a);
  if (r > Math.PI) r -= TWO_PI;
  return r;
}

export const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Interpolation d'angle par le plus court chemin. */
export function lerpAngle(a: Radians, b: Radians, t: number): Radians {
  return a + wrapAnglePi(b - a) * t;
}
