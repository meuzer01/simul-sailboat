/**
 * Plan du port de Mesnil-Saint-Père (repère monde, m ; origine = centre du
 * bassin du premier relevé). Relevé sur la capture satellite rapprochée envoyée
 * par fab (0,55 m/px, calée sur la vue d'ensemble) : longue digue en enrochement
 * partie du sud-ouest, qui remonte vers le nord puis revient vers l'est ; bassin
 * ouvert au nord-est ; quai au sud-est avec deux pontons garnis de bateaux et un
 * troisième plus long, peu occupé ; long ponton isolé au nord, qui sert de
 * brise-vague à l'entrée du port (on n'y accoste pas, précisé par fab) ;
 * cale de mise à l'eau à l'angle de la plage, qui file au nord-est.
 *
 * Aussi : le mini-port du Club Nautique Haute Seine, sur la presqu'île des
 * Grands Sillons, et les deux petits pontons isolés du lac (embarcadère de
 * Lusigny, base nautique de la Picarde).
 *
 * Utilisé à la fois par la simulation (collisions) et par le rendu.
 */
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import { degToRad } from '@/core/units';
import { HAUTE_SEINE_BASE } from './bases';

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

/** Quai du bassin (rive sud-est du port), du pied de la digue vers le nord-est. */
const QUAY_SOUTH: Vec2 = { x: 128.7, y: -228 };
export const QUAY_LENGTH = 128;
/** Direction du quai (≈ 43°) et normale vers le bassin (≈ 313°). */
export const QUAY_DIR = bearingToUnit(degToRad(43));
export const QUAY_NORMAL = bearingToUnit(degToRad(313));

/** Point du quai à `t` mètres de son extrémité sud. */
export function quayPoint(t: number): Vec2 {
  return add(QUAY_SOUTH, QUAY_DIR, t);
}

/** Axe de la digue en enrochement, de l'enracinement (à terre, au sud-ouest) au musoir. */
export const BREAKWATER_AXIS: readonly Vec2[] = catmullRom(
  [
    { x: 76.7, y: -241.6 }, // dans la berge : sans lui, la digue s'arrêtait dans l'eau
    { x: 57.6, y: -222.5 },
    { x: 11, y: -176 },
    { x: -43.7, y: -121.3 },
    { x: -92.9, y: -69.3 },
    { x: -125.8, y: -25.5 },
    { x: -144.9, y: 23.7 },
    { x: -147.6, y: 73 },
    { x: -139.4, y: 111.3 },
    { x: -117.6, y: 149.6 },
    { x: -82, y: 190.6 },
    { x: -43.7, y: 228.9 },
    { x: -16.3, y: 249.2 },
    { x: 13.8, y: 252.4 },
    { x: 41.1, y: 245.3 },
  ],
  8,
);
/** Demi-largeur de la digue au niveau de l'eau (m) et hauteur de la crête. */
export const BREAKWATER_HALF_WIDTH = 9;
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
  /** Catways et bateaux seulement au-delà de cette distance de la racine (m). */
  boatsFrom?: number;
  /**
   * Places relevées une à une (distance à la racine, m), côté bâbord et tribord en
   * regardant le large. Remplace la répartition régulière et `occupancy`.
   */
  berths?: { left: readonly number[]; right: readonly number[] };
  /** Longueur typique des bateaux amarrés (m). */
  boatLength?: number;
  /** Faux si l'ouvrage n'est pas fait pour accoster (brise-vague). Vrai par défaut. */
  berthing?: boolean;
}

/**
 * Pontons du quai : deux garnis de bateaux, le troisième (au nord) plus long et peu
 * occupé. Longueurs réelles relevées sur OpenStreetMap (2026-12-27).
 */
export const PONTOONS: readonly PontoonDef[] = [
  { t: 40.8, length: 140, occupancy: 0.9 },
  { t: 77.6, length: 151, occupancy: 0.9 },
  { t: 120.7, length: 163, occupancy: 0.22 },
].map((d, i) => ({
  id: `ponton-${String.fromCharCode(65 + i)}`,
  root: quayPoint(d.t),
  dir: QUAY_NORMAL,
  length: d.length,
  width: 2.4,
  fingerSpacing: 3.6,
  fingerLength: 8,
  occupancy: d.occupancy,
  boatsFrom: 12,
}));

/**
 * Long ponton isolé au nord du bassin, qui part de l'angle de la plage : simple
 * brise-vague à l'entrée du port, on n'y accoste pas (fab, 2026-12-27).
 * Longueur réelle relevée sur OpenStreetMap.
 */
export const WAVE_BREAKER: PontoonDef = {
  id: 'brise-vague-entree',
  berthing: false,
  root: { x: 194.4, y: -0.9 },
  dir: bearingToUnit(degToRad(310)),
  length: 154,
  width: 2.2,
  fingerSpacing: 0,
  fingerLength: 0,
  occupancy: 0,
};

/** Cale de mise à l'eau : rampe béton qui descend dans l'eau, à l'angle du quai et de la plage. */
export const SLIPWAY = {
  top: { x: 228, y: -28 },
  dir: bearingToUnit(degToRad(292)),
  length: 32,
  width: 14,
};

/** Feux d'entrée (IALA A) : vert sur le musoir de la digue, bouée rouge côté plage. */
export const ENTRANCE_MARKS: readonly { position: Vec2; side: 'tribord' | 'babord' }[] = [
  { position: BREAKWATER_TIP, side: 'tribord' },
  { position: { x: 172, y: 92 }, side: 'babord' },
];

/** Bassin du port (pour la zone réglementée « port ») : digue, ouverture au nord-est, quai. */
export const PORT_BASIN: readonly Vec2[] = [
  { x: 57.6, y: -222.5 },
  { x: -43.7, y: -121.3 },
  { x: -125.8, y: -25.5 },
  { x: -147.6, y: 73 },
  { x: -117.6, y: 149.6 },
  { x: -43.7, y: 228.9 },
  { x: 13.8, y: 252.4 },
  { x: 41.1, y: 245.3 },
  { x: 215, y: 12 },
  { x: 196, y: -5 },
  { x: 198, y: -80 },
  quayPoint(QUAY_LENGTH),
  quayPoint(0),
];

/** Bâtiments du front de port (capitainerie, brasserie, base nautique…), alignés sur la rue du Lac. */
export const PORT_BUILDINGS: readonly { center: Vec2; size: [number, number, number]; bearing: number; roof: 'plat' | 'pente' }[] = [
  { center: { x: 416, y: 13 }, size: [30, 16, 8], bearing: degToRad(43), roof: 'plat' },
  { center: { x: 443, y: 68 }, size: [45, 20, 9], bearing: degToRad(43), roof: 'plat' },
  { center: { x: 312, y: -190 }, size: [32, 22, 8], bearing: degToRad(43), roof: 'plat' },
  { center: { x: 268, y: -62 }, size: [24, 12, 7], bearing: degToRad(43), roof: 'pente' },
];

/** Parc à dériveurs de la base nautique, derrière l'angle de la plage. */
export const DINGHY_PARK = { center: { x: 262, y: -10 }, bearing: degToRad(43), rows: 4, cols: 8, spacing: 6.5 };

/** Mini-port du Club Nautique Haute Seine (presqu'île des Grands Sillons). */
export const CLUB_PORT = {
  label: 'Club Nautique Haute Seine',
  pontoon: {
    id: 'ponton-club-haute-seine',
    root: { x: -1607.8, y: 3303.1 },
    dir: bearingToUnit(degToRad(27.8)),
    // Longueur réelle ≈ 165 m (capture recalée sur le contour OpenStreetMap du lac, 2026-12-27).
    length: 165,
    width: 2.2,
    fingerSpacing: 3.2,
    fingerLength: 6,
    occupancy: 1,
    boatsFrom: 50,
    // Bateaux relevés sur la vue aérienne de fab : groupés vers le large, avec des vides.
    berths: {
      left: [54.4, 71.1, 77.7, 85.2, 96.8, 108.4, 115.9, 123.8, 127.5, 131.6, 135.1, 138.5, 145.1, 150.1],
      right: [108.9, 113.0, 120.5, 131.2, 136.2, 140.0, 151.9, 155.1, 158.3, 161.5],
    },
    boatLength: 5,
  } satisfies PontoonDef,
  /** Cale au sud de la presqu'île. */
  slipway: { top: { x: -1508.7, y: 3042 }, dir: bearingToUnit(degToRad(180)), length: 36, width: 9 },
  /** Club-house (détail dans bases.ts) : la rive est dégagée autour. */
  clubHouse: HAUTE_SEINE_BASE.buildings[0]!,
};

/** Plan d'eau dragué autour du ponton du club (accès et accostage avec 1,50 m de tirant d'eau). */
export const CLUB_BASIN: readonly Vec2[] = (() => {
  const p = CLUB_PORT.pontoon;
  const side = { x: -p.dir.y, y: p.dir.x };
  const at = (s: number, k: number): Vec2 => ({ x: p.root.x + p.dir.x * s + side.x * k, y: p.root.y + p.dir.y * s + side.y * k });
  return [at(-25, -45), at(p.length + 30, -45), at(p.length + 30, 45), at(-25, 45)];
})();

/** Tronçon de petit ponton : rectangle autour de l'axe from → to. */
export interface PierSegment {
  from: Vec2;
  to: Vec2;
  width: number;
  /** 'pieux' : tablier fixe ; 'flottant' : au ras de l'eau ; 'passerelle' : de la berge au flottant. */
  kind: 'pieux' | 'flottant' | 'passerelle';
}

/** Petit ponton isolé, sans catway ni bateau. */
export interface SmallPierDef {
  id: string;
  label: string;
  /** Du pied (à terre) vers le large. */
  segments: readonly PierSegment[];
  /** Rayon sans rideau d'arbres autour du pied (m). */
  clearing: number;
}

/**
 * Petits pontons relevés sur les captures rapprochées de fab (2026-12-27),
 * calées sur la vue d'ensemble (voir CAPTURES dans tools/world/extract_lake.py).
 */
export const SMALL_PIERS: readonly SmallPierDef[] = [
  {
    id: 'embarcadere-lusigny',
    label: 'Embarcadère de Lusigny',
    // Passerelle vers l'est, plateforme en travers, puis bras en L vers le large.
    segments: [
      { from: { x: -2926.9, y: 906.6 }, to: { x: -2903.1, y: 901.1 }, width: 2.2, kind: 'pieux' },
      { from: { x: -2901.6, y: 907.2 }, to: { x: -2904.9, y: 892.8 }, width: 3.4, kind: 'pieux' },
      { from: { x: -2901.9, y: 905 }, to: { x: -2886.5, y: 900.9 }, width: 2.5, kind: 'pieux' },
    ],
    clearing: 40,
  },
  {
    id: 'ponton-picarde',
    label: 'Ponton de la base nautique de la Picarde',
    segments: [
      { from: { x: -1437.1, y: 4045.1 }, to: { x: -1448.3, y: 4042.8 }, width: 1.8, kind: 'passerelle' },
      { from: { x: -1448.3, y: 4042.8 }, to: { x: -1461.8, y: 4040.4 }, width: 3, kind: 'flottant' },
    ],
    clearing: 70,
  },
];

/**
 * Eau draguée le long des deux petits pontons, jusqu'au large : on y accoste
 * avec 1,50 m de tirant d'eau (demande de fab, 2026-12-30).
 */
export const PIER_BASINS: readonly (readonly Vec2[])[] = [
  // Lusigny : à l'est de la plateforme.
  [{ x: -2906, y: 872 }, { x: -2820, y: 850 }, { x: -2820, y: 940 }, { x: -2906, y: 928 }],
  // Picarde : autour du flottant, vers l'ouest.
  [{ x: -1447, y: 4015 }, { x: -1447, y: 4068 }, { x: -1530, y: 4078 }, { x: -1530, y: 4000 }],
];

/** Point de départ : au large de l'entrée du port, cap à l'ouest. */
export const PORT_SPAWN = { position: { x: -90, y: 430 }, heading: degToRad(270), label: 'Sortie du port de Mesnil-Saint-Père' };
