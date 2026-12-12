/**
 * Repères et conventions d'angles. À LIRE avant de toucher à la physique ou au rendu.
 *
 * 1. Repère « monde » de la simulation (plan horizontal du lac), en mètres :
 *      east  = +x  (vers l'Est)
 *      north = +y  (vers le Nord)
 *    Origine : point de référence du lac (voir GEO_ORIGIN), au niveau de l'eau.
 *
 * 2. Repère Three.js (rendu seulement), Y vers le haut :
 *      three.x =  east
 *      three.y =  altitude (0 = surface de l'eau)
 *      three.z = -north
 *    Ne convertissez qu'avec `worldToThree` / `bearingToThreeYaw`.
 *
 * 3. Angles « relèvement » (cap, direction du vent) : convention compas.
 *      0 = Nord, π/2 = Est, π = Sud, 3π/2 = Ouest, sens horaire, dans [0, 2π[.
 *    Le vent est donné d'où il VIENT (convention météo/marine) :
 *      vent du Nord → windFrom = 0.
 *
 * 4. Angles relatifs au bateau (angle du vent apparent, angle de bôme, gîte…) :
 *      dans ]-π, π], positif = tribord (droite), négatif = bâbord (gauche).
 *    Gîte positive = le bateau penche sur tribord.
 *
 * 5. Repère bateau (pour les efforts) : avant = +x_b, tribord = +y_b.
 */

import type { Meters, Radians } from './units';
import { wrapAngle2Pi, wrapAnglePi } from './units';

/** Vecteur 2D dans le plan horizontal du monde (east, north). */
export interface Vec2 {
  x: number; // composante Est
  y: number; // composante Nord
}

export const vec2 = (x = 0, y = 0): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const length = (a: Vec2): number => Math.hypot(a.x, a.y);

/** Vecteur unitaire pointant VERS le relèvement donné. */
export function bearingToUnit(bearing: Radians): Vec2 {
  return { x: Math.sin(bearing), y: Math.cos(bearing) };
}

/** Relèvement (direction vers laquelle pointe v), dans [0, 2π[. */
export function unitToBearing(v: Vec2): Radians {
  return wrapAngle2Pi(Math.atan2(v.x, v.y));
}

/**
 * Vecteur vitesse du vent (direction où l'air VA) à partir de la convention
 * météo (direction d'où il VIENT) et de sa vitesse.
 */
export function windFromToVector(windFrom: Radians, speed: number): Vec2 {
  return scale(bearingToUnit(windFrom), -speed);
}

/** Inverse de windFromToVector : { from, speed }. */
export function windVectorToFrom(v: Vec2): { from: Radians; speed: number } {
  const speed = length(v);
  if (speed === 0) return { from: 0, speed: 0 };
  return { from: wrapAngle2Pi(Math.atan2(-v.x, -v.y)), speed };
}

/**
 * Projette un vecteur monde dans le repère bateau (avant, tribord).
 * `heading` = cap du bateau (relèvement de son axe avant).
 */
export function worldToBoat(v: Vec2, heading: Radians): { fwd: number; stbd: number } {
  const f = bearingToUnit(heading);
  const s = bearingToUnit(heading + Math.PI / 2);
  return { fwd: dot(v, f), stbd: dot(v, s) };
}

/** Inverse de worldToBoat. */
export function boatToWorld(fwd: number, stbd: number, heading: Radians): Vec2 {
  const f = bearingToUnit(heading);
  const s = bearingToUnit(heading + Math.PI / 2);
  return { x: f.x * fwd + s.x * stbd, y: f.y * fwd + s.y * stbd };
}

/**
 * Angle relatif d'où vient un vent par rapport à l'axe du bateau, dans ]-π, π].
 * 0 = vent de face, +π/2 = vent venant de tribord (travers tribord), ±π = vent arrière.
 */
export function relativeWindAngle(windFrom: Radians, heading: Radians): Radians {
  return wrapAnglePi(windFrom - heading);
}

/** Position monde → coordonnées Three.js. */
export function worldToThree(p: Vec2, altitude: Meters = 0): { x: number; y: number; z: number } {
  return { x: p.x, y: altitude, z: -p.y };
}

/** Coordonnées Three.js → position monde (l'altitude est ignorée). */
export function threeToWorld(x: number, z: number): Vec2 {
  return { x, y: -z };
}

/**
 * Rotation autour de l'axe Y Three.js pour un objet dont l'avant est modélisé
 * vers -Z (convention glTF/Three), afin qu'il pointe au relèvement donné.
 */
export function bearingToThreeYaw(bearing: Radians): Radians {
  return -bearing;
}

/**
 * Origine géographique du repère monde : centre du bassin du port de
 * Mesnil-Saint-Père (lot « Univers », voir src/world/port.ts).
 */
export const GEO_ORIGIN = { latDeg: 48.2558, lonDeg: 4.3356 } as const;

const EARTH_RADIUS: Meters = 6_371_000;

/** Lat/lon (degrés) → repère monde, projection équirectangulaire locale (précise à l'échelle du lac). */
export function latLonToWorld(latDeg: number, lonDeg: number): Vec2 {
  const toRad = Math.PI / 180;
  const lat0 = GEO_ORIGIN.latDeg * toRad;
  return {
    x: (lonDeg - GEO_ORIGIN.lonDeg) * toRad * EARTH_RADIUS * Math.cos(lat0),
    y: (latDeg - GEO_ORIGIN.latDeg) * toRad * EARTH_RADIUS,
  };
}
