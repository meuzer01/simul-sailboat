/**
 * ACCOSTAGE : bateaux à quai, places où le joueur peut s'amarrer et obstacles
 * fins des pontons (tablier, catways, coques), pour les chocs à basse vitesse.
 *
 * Demande de fab (2026-12-30) : on accoste sur un catway au port de Mesnil et au
 * Club Nautique Haute Seine, le long du ponton à Lusigny et à la Picarde. Les
 * numéros des places sont ceux des vues de dessus qu'il a reçues.
 *
 * Aucune dépendance à Three.js : sert à la simulation ET au rendu.
 */
import type { Berth, HullObstacle } from '@/contracts';
import type { Vec2 } from '@/core/frame';
import { unitToBearing } from '@/core/frame';
import type { Meters } from '@/core/units';
import { hash2 } from './geometry';
import { CLUB_PORT, PONTOONS, SMALL_PIERS, WAVE_BREAKER, type PierSegment, type PontoonDef } from './port';

/** Places ouvertes au joueur, choisies par fab parmi toutes celles de `ALL_BERTHS`. */
export const OPEN_BERTHS: readonly string[] = ['A3', 'B2', 'B4', 'C31', 'C32', 'E11', 'F1', 'F2', 'G1', 'G2'];

export interface MooredBoat {
  position: Vec2;
  /** Direction de l'étrave (vers le ponton). */
  bow: Vec2;
  length: Meters;
  /** Graine d'aspect (couleurs, léger angle). */
  seed: number;
}

/** Point à `s` m de la racine et `off` m sur le côté (+ = bâbord en regardant le large). */
const onPontoon = (p: PontoonDef, s: number, off = 0): Vec2 => ({
  x: p.root.x + p.dir.x * s - p.dir.y * off,
  y: p.root.y + p.dir.y * s + p.dir.x * off,
});

/** Places d'un ponton : distance à la racine et côté (+1 = bâbord en regardant le large). */
function slots(p: PontoonDef): [number, number][] {
  if (p.berths) return [...p.berths.left.map((s): [number, number] => [s, 1]), ...p.berths.right.map((s): [number, number] => [s, -1])];
  const out: [number, number][] = [];
  for (let s = (p.boatsFrom ?? 0) + p.fingerSpacing * 2; s < p.length - 2; s += p.fingerSpacing * 2) out.push([s, -1], [s, 1]);
  return out;
}

/** Longueur du voilier du joueur, et écart entre son étrave et le ponton. */
const PLAYER_LENGTH = 7.93;
const BOW_GAP = 0.45;
/** Écart entre l'axe du bateau et le bord du ponton, amarré le long. */
const ALONGSIDE = 1.75;

/** Dessus du tablier au-dessus de l'eau (voir view/port3d.ts). */
const FLOAT_LEVEL = 0.475;
const PILE_LEVEL = 1.045;

const catwayBerth = (id: string, place: string, p: PontoonDef, s: number, k: number): Berth => ({
  id,
  place,
  kind: 'catway',
  position: onPontoon(p, s, k * (p.width / 2 + BOW_GAP + PLAYER_LENGTH / 2)),
  heading: unitToBearing({ x: p.dir.y * k, y: -p.dir.x * k }),
  // Un pas de côté : vu du bateau qui arrive, le mât ne cache pas le commissaire.
  quay: { position: onPontoon(p, s + 1.4), level: FLOAT_LEVEL },
});

const alongBerth = (id: string, place: string, g: PierSegment, s: number, k: number): Berth => {
  const len = Math.hypot(g.to.x - g.from.x, g.to.y - g.from.y);
  const d = { x: (g.to.x - g.from.x) / len, y: (g.to.y - g.from.y) / len };
  const off = k * (g.width / 2 + ALONGSIDE);
  return {
    id,
    place,
    kind: 'quai',
    position: { x: g.from.x + d.x * s - d.y * off, y: g.from.y + d.y * s + d.x * off },
    heading: unitToBearing(d),
    quay: { position: { x: g.from.x + d.x * s, y: g.from.y + d.y * s }, level: g.kind === 'pieux' ? PILE_LEVEL : FLOAT_LEVEL },
  };
};

/** Places possibles au club, dans les vides entre les bateaux : [distance à la racine, côté]. */
const CLUB_BERTHS: readonly [number, number][] = [
  [58, -1], [62.7, 1], [65, -1], [72, -1], [79, -1], [86, -1], [91, 1], [93, -1], [100, -1], [102.6, 1], [146, -1],
];
/** Au club, le catway d'une place du joueur est à 2 m de son axe, côté terre. */
const CLUB_FINGER = 2;

const boats: MooredBoat[] = [];
const berths: Berth[] = [];
let seed = 0;
for (const p of [...PONTOONS, CLUB_PORT.pontoon]) {
  const letter = p.id.slice(-1);
  let free = 0;
  for (const [s, k] of slots(p)) {
    seed++;
    if (!p.berths && hash2(seed, 3, 41) > p.occupancy) {
      free++;
      berths.push(catwayBerth(`${letter}${free}`, 'port de Mesnil-Saint-Père', p, s, k));
      continue;
    }
    const length = (p.boatLength ?? 7) + hash2(seed, 3, 42) * 3.5;
    boats.push({ position: onPontoon(p, s, k * (p.width / 2 + length / 2 + 0.4)), bow: { x: p.dir.y * k, y: -p.dir.x * k }, length, seed });
  }
}
CLUB_BERTHS.forEach(([s, k], i) => berths.push(catwayBerth(`E${i + 1}`, CLUB_PORT.label, CLUB_PORT.pontoon, s, k)));
const lusigny = SMALL_PIERS[0]!.segments[2]!;
const picarde = SMALL_PIERS[1]!.segments[1]!;
berths.push(
  alongBerth('F1', 'embarcadère de Lusigny', lusigny, 10, 1),
  alongBerth('F2', 'embarcadère de Lusigny', lusigny, 10, -1),
  alongBerth('G1', 'base nautique de la Picarde', picarde, 9, -1),
  alongBerth('G2', 'base nautique de la Picarde', picarde, 9, 1),
);

export const MOORED_BOATS: readonly MooredBoat[] = boats;
export const ALL_BERTHS: readonly Berth[] = berths;
export const BERTHS: readonly Berth[] = berths.filter((b) => OPEN_BERTHS.includes(b.id));

/** Catways d'un ponton : distance à la racine et côté. */
export function fingerSlots(p: PontoonDef): [number, number][] {
  if (p.fingerSpacing === 0) return [];
  // Relevé un à un (club) : un catway juste avant chaque bateau, plus ceux des places du joueur.
  if (p.berths) {
    const own = CLUB_BERTHS.filter((_, i) => OPEN_BERTHS.includes(`E${i + 1}`)).map(([s, k]): [number, number] => [s - CLUB_FINGER, k]);
    return [...slots(p).map(([s, k]): [number, number] => [s - 1.6, k]), ...own];
  }
  const out: [number, number][] = [];
  for (let s = (p.boatsFrom ?? 0) + p.fingerSpacing; s < p.length - 1; s += p.fingerSpacing * 2) out.push([s, -1], [s, 1]);
  return out;
}

export const FINGER_WIDTH = 0.7;
/** Largeur de la coque des bateaux à quai, rapportée à leur longueur. */
const MOORED_BEAM = 0.34;

function buildDocks(): HullObstacle[] {
  const out: HullObstacle[] = [];
  const add = (kind: HullObstacle['kind'], a: Vec2, b: Vec2, radius: number): void => {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    out.push({
      kind,
      index: out.length,
      position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      heading: unitToBearing({ x: (b.x - a.x) / len, y: (b.y - a.y) / len }),
      halfLength: Math.max(0, len / 2 - radius),
      radius,
    });
  };
  for (const p of [...PONTOONS, WAVE_BREAKER, CLUB_PORT.pontoon]) {
    add('ponton', p.root, onPontoon(p, p.length), p.width / 2);
    for (const [s, k] of fingerSlots(p)) add('catway', onPontoon(p, s, k * (p.width / 2)), onPontoon(p, s, k * (p.width / 2 + p.fingerLength)), FINGER_WIDTH / 2);
  }
  for (const s of SMALL_PIERS) for (const g of s.segments) add('ponton', g.from, g.to, g.width / 2);
  for (const b of MOORED_BOATS) {
    const h = b.length / 2;
    const end = (k: number): Vec2 => ({ x: b.position.x + b.bow.x * h * k, y: b.position.y + b.bow.y * h * k });
    add('amarre', end(-1), end(1), (b.length * MOORED_BEAM) / 2 * 0.95);
  }
  return out;
}

/** Tous les obstacles fins des pontons. */
export const DOCKS: readonly HullObstacle[] = buildDocks();
