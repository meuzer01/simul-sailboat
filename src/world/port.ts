/**
 * Plan du port de Mesnil-Saint-Père (repère monde, m ; origine = centre du
 * bassin). Relevé sur la vue satellite (échelle 4,8 m/px) et recoupé avec la
 * photo aérienne : digue courbe en enrochement ouverte au nord, trois pontons
 * perpendiculaires au quai, long ponton de la base nautique, cale de mise à
 * l'eau, plage au nord-est.
 *
 * Utilisé à la fois par la simulation (collisions) et par le rendu.
 */
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import { degToRad } from '@/core/units';

const add = (a: Vec2, b: Vec2, k = 1): Vec2 => ({ x: a.x + b.x * k, y: a.y + b.y * k });

/** Échantillonne une courbe de Catmull-Rom passant par les points donnés. */
export function catmullRom(points: readonly Vec2[], samplesPerSegment = 8): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = s / samplesPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

/** Quai du bassin (rive est du port), du pied de la digue vers le nord. */
const QUAY_SOUTH: Vec2 = { x: 108, y: -204 };
const QUAY_NORTH: Vec2 = { x: 189.6, y: 2.4 };
/** Direction du quai (≈ 22°) et normale vers le bassin (≈ 292°). */
export const QUAY_DIR = bearingToUnit(degToRad(21.6));
export const QUAY_NORMAL = bearingToUnit(degToRad(291.6));

/** Point du quai à `t` mètres du pied de la digue. */
export function quayPoint(t: number): Vec2 {
  return add(QUAY_SOUTH, QUAY_DIR, t);
}

/** Axe de la digue en enrochement, de l'enracinement (à terre) au musoir. */
export const BREAKWATER_AXIS: readonly Vec2[] = catmullRom(
  [
    { x: 18, y: -196 },
    { x: -40, y: -140 },
    { x: -100, y: -60 },
    { x: -140, y: 40 },
    { x: -130, y: 150 },
    { x: -78, y: 222 },
    { x: -10, y: 246 },
    { x: 30, y: 243 },
  ],
  10,
);
/** Demi-largeur de la digue au niveau de l'eau (m) et hauteur de la crête. */
export const BREAKWATER_HALF_WIDTH = 6;
export const BREAKWATER_CREST = 2.6;
export const BREAKWATER_TIP = BREAKWATER_AXIS[BREAKWATER_AXIS.length - 1]!;

export interface PontoonDef {
  id: string;
  root: Vec2;
  /** Direction vers le large (unitaire). */
  dir: Vec2;
  length: number;
  /** Largeur du ponton principal (m). */
  width: number;
  /** Catways (doigts) de part et d'autre, tous les `fingerSpacing` m. */
  fingerSpacing: number;
  fingerLength: number;
  /** Probabilité qu'une place soit occupée par un bateau. */
  occupancy: number;
}

/** Trois pontons de plaisance (comme sur la photo aérienne). */
export const PONTOONS: readonly PontoonDef[] = [45, 85, 125].map((t, i) => ({
  id: `ponton-${String.fromCharCode(65 + i)}`,
  root: quayPoint(t),
  dir: QUAY_NORMAL,
  length: 105,
  width: 2.4,
  fingerSpacing: 3.6,
  fingerLength: 8,
  occupancy: 0.82,
}));

/** Long ponton de la base nautique (dériveurs), qui part de la cale. */
export const NAUTICAL_PIER: PontoonDef = {
  id: 'ponton-base-nautique',
  root: QUAY_NORTH,
  dir: bearingToUnit(degToRad(308.5)),
  length: 190,
  width: 2.2,
  fingerSpacing: 0,
  fingerLength: 0,
  occupancy: 0,
};

/** Cale de mise à l'eau : rampe béton qui descend dans l'eau. */
export const SLIPWAY = {
  top: add(QUAY_NORTH, QUAY_DIR, 28),
  dir: bearingToUnit(degToRad(300)),
  length: 45,
  width: 14,
};

/** Feux d'entrée (IALA A) : vert sur le musoir de la digue, rouge en face. */
export const ENTRANCE_MARKS: readonly { position: Vec2; side: 'tribord' | 'babord' }[] = [
  { position: BREAKWATER_TIP, side: 'tribord' },
  { position: { x: 118, y: 196 }, side: 'babord' },
];

/** Bassin du port (pour la zone réglementée « port »). */
export const PORT_BASIN: readonly Vec2[] = [
  { x: 30, y: 243 },
  { x: 125, y: 205 },
  { x: 200, y: 30 },
  { x: 108, y: -204 },
  { x: 18, y: -196 },
  { x: -100, y: -60 },
  { x: -140, y: 40 },
  { x: -130, y: 150 },
  { x: -78, y: 222 },
];

/** Bâtiments du front de port (capitainerie, base nautique, club-house…). */
export const PORT_BUILDINGS: readonly { center: Vec2; size: [number, number, number]; bearing: number; roof: 'plat' | 'pente' }[] = [
  { center: add(add(QUAY_NORTH, QUAY_NORMAL, -55), QUAY_DIR, 70), size: [60, 14, 7], bearing: degToRad(21.6), roof: 'plat' },
  { center: add(add(QUAY_NORTH, QUAY_NORMAL, -55), QUAY_DIR, 130), size: [45, 16, 8], bearing: degToRad(21.6), roof: 'plat' },
  { center: add(add(QUAY_NORTH, QUAY_NORMAL, -60), QUAY_DIR, -40), size: [24, 12, 9], bearing: degToRad(21.6), roof: 'pente' },
  { center: add(add(QUAY_NORTH, QUAY_NORMAL, -110), QUAY_DIR, 20), size: [70, 22, 9], bearing: degToRad(21.6), roof: 'pente' },
];

/** Point de départ : au large de l'entrée du port, cap à l'ouest. */
export const PORT_SPAWN = { position: { x: -90, y: 430 }, heading: degToRad(270), label: 'Sortie du port de Mesnil-Saint-Père' };
