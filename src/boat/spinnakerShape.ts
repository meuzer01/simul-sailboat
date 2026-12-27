/**
 * Forme 3D du spi symétrique, établi sur son tangon. Fonctions pures (repère
 * bateau : x avant, y tribord, z haut), testées sous Node.
 *
 * Le spi tient par trois points : la tête (drisse, sous la tête de mât), le
 * point d'amure (au bout du tangon, au vent) et le point d'écoute (sous le
 * vent). Entre les trois, la toile est un ballon : chaque tranche horizontale
 * est un arc de cercle, et les épaules s'arrondissent vers la tête.
 *
 * Grille (u, v) : u = 0 au guindant (côté tangon) → 1 à la chute (côté écoute),
 * v = 0 à la bordure → 1 en tête.
 */
import type { BoatGeometry, BoatVec3, SpinnakerState } from '@/contracts';
import { clamp, degToRad } from '@/core/units';
import { FOOT_CHORD, POLE_LENGTH } from '@/physics/spinnaker';

/** Hauteur du tangon au-dessus de l'eau (automatique : horizontal, points d'amure et d'écoute au même niveau). */
export const POLE_HEIGHT = 2.55;

export interface SpinnakerCorners {
  tack: BoatVec3;
  clew: BoatVec3;
  head: BoatVec3;
  /** Talon du tangon, sur le mât. */
  poleHeel: BoatVec3;
  /** Bout du tangon : au point d'amure, sauf pendant l'empannage. */
  poleTip: BoatVec3;
  /** Direction de la corde, de l'amure vers l'écoute (horizontale, unitaire). */
  chord: { x: number; y: number };
  /** Direction du creux : là où le vent pousse la toile (horizontale, unitaire). */
  belly: { x: number; y: number };
}

/** Points d'amure et d'écoute, tangon établi sur le bord `side` (+1 tribord, -1 bâbord). */
function cornersOn(heel: BoatVec3, s: Readonly<SpinnakerState>, side: number): { tack: BoatVec3; clew: BoatVec3 } {
  const tack = { x: heel.x + POLE_LENGTH * Math.cos(s.poleAngle), y: side * POLE_LENGTH * Math.sin(s.poleAngle), z: POLE_HEIGHT };
  const clew = { x: tack.x - FOOT_CHORD * Math.cos(s.clewAngle), y: tack.y - side * FOOT_CHORD * Math.sin(s.clewAngle), z: POLE_HEIGHT };
  return { tack, clew };
}

const mix = (a: BoatVec3, b: BoatVec3, t: number): BoatVec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

/**
 * Les points d'accroche pour un réglage donné. Pendant l'empannage (`side` entre
 * -1 et 1), la toile reste gonflée : l'amure d'un bord devient l'écoute de
 * l'autre, et le tangon passe sous l'étai, bout baissé.
 */
export function spinnakerCorners(g: BoatGeometry, s: Readonly<SpinnakerState>): SpinnakerCorners {
  const side = s.side >= 0 ? 1 : -1;
  const poleHeel = { x: g.mast.step.x + 0.08, y: 0, z: POLE_HEIGHT };
  const star = cornersOn(poleHeel, s, 1);
  const port = cornersOn(poleHeel, s, -1);
  const t = (clamp(s.side, -1, 1) + 1) / 2;
  const starboard = mix(port.clew, star.tack, t);
  const larboard = mix(port.tack, star.clew, t);
  const [tack, clew] = side > 0 ? [starboard, larboard] : [larboard, starboard];
  const len = Math.hypot(clew.x - tack.x, clew.y - tack.y) || 1;
  const chord = { x: (clew.x - tack.x) / len, y: (clew.y - tack.y) / len };
  // Perpendiculaire à la bordure, vers l'avant et sous le vent.
  const belly = { x: -side * chord.y, y: side * chord.x };
  const passing = 1 - Math.abs(clamp(s.side, -1, 1));
  const a = s.poleAngle * s.side;
  const reach = POLE_LENGTH * (1 - 0.25 * passing);
  const poleTip = passing > 0 ? { x: poleHeel.x + reach * Math.cos(a), y: reach * Math.sin(a), z: POLE_HEIGHT - 0.9 * passing } : tack;
  const head = { x: g.mast.hounds.x + 0.18, y: -s.side * 0.05, z: g.mast.hounds.z - 0.1 };
  return { tack, clew, head, poleHeel, poleTip, chord, belly };
}

/** Demi-largeur (corde) relative à la hauteur v : pleine à mi-hauteur, épaules rondes, 0 en tête. */
export function widthProfile(v: number): number {
  const t = clamp(1 - v, 0, 1);
  return Math.pow(t, 0.55) * (1 + 0.9 * v);
}

/** Demi-ouverture de l'arc à la hauteur v : plus rond vers la tête. */
const arcHalfAngle = (v: number): number => degToRad(80 - 4 * Math.sin(Math.PI * v));

/** Point (u, v) du spi, en repère bateau. `out` est réutilisé pour éviter les allocations. */
export function spinnakerPoint(
  c: Readonly<SpinnakerCorners>,
  s: Readonly<SpinnakerState>,
  time: number,
  u: number,
  v: number,
  out: BoatVec3 = { x: 0, y: 0, z: 0 },
): BoatVec3 {
  const hoist = clamp(s.hoist, 0, 1);
  const collapse = clamp(s.collapse, 0, 1);
  const curl = clamp(s.curl, 0, 1);
  // Pendant l'envoi, la toile monte en torche puis s'ouvre.
  const open = clamp((hoist - 0.55) / 0.45, 0, 1);
  const spread = 0.12 + 0.88 * open;

  const foot = Math.hypot(c.clew.x - c.tack.x, c.clew.y - c.tack.y);
  const half = (foot / 2 + (FOOT_CHORD / 2 - foot / 2) * v) * widthProfile(v);
  const phiMax = arcHalfAngle(v);
  const phi = (2 * u - 1) * phiMax;
  let along = (half * Math.sin(phi)) / Math.sin(phiMax);
  let depth = (half * (Math.cos(phi) - Math.cos(phiMax))) / Math.sin(phiMax);
  // Le ballon s'écarte du mât : le vent soulève toute la voile vers l'avant.
  depth += 0.75 * Math.sin(Math.PI * Math.min(1, v * 1.05)) * (1 - 0.5 * collapse);

  // Bord au vent qui se replie (spi trop choqué), surtout aux épaules.
  if (curl > 0) {
    const edge = clamp(1 - u / 0.3, 0, 1) ** 1.6 * Math.sin(Math.PI * clamp(v * 0.95 + 0.04, 0, 1));
    const flap = 1 + 0.25 * Math.sin(9 * time + 6 * v);
    along += curl * 1.1 * edge * flap;
    depth -= curl * 0.55 * edge * flap;
  }
  // Dégonflé : le creux s'effondre et la toile bat.
  if (collapse > 0) {
    depth *= 1 - 0.8 * collapse;
    along *= 1 - 0.35 * collapse * v;
    const free = Math.sin(Math.PI * u) * (1 - 0.6 * v) + 0.3 * u;
    depth += collapse * free * (0.35 * Math.sin(7 * time - 8 * u + 5 * v) + 0.18 * Math.sin(12.5 * time + 11 * u - 7 * v));
  }
  // Respiration très légère d'un spi gonflé.
  depth += 0.03 * Math.sin(2.1 * time + 3 * v) * Math.sin(Math.PI * u);

  const footMid = { x: (c.tack.x + c.clew.x) / 2, y: (c.tack.y + c.clew.y) / 2 };
  const mx = footMid.x + (c.head.x - footMid.x) * v;
  const my = footMid.y + (c.head.y - footMid.y) * v;
  out.x = mx + (c.chord.x * along + c.belly.x * depth) * spread;
  out.y = my + (c.chord.y * along + c.belly.y * depth) * spread;
  // Bordure un peu ronde, plus basse au milieu.
  const skirt = 0.35 * Math.sin(Math.PI * u) * (1 - v) ** 4;
  const headZ = POLE_HEIGHT + 0.3 + (c.head.z - POLE_HEIGHT - 0.3) * hoist;
  out.z = POLE_HEIGHT + (headZ - POLE_HEIGHT) * v - skirt;
  return out;
}

/** Hauteur relative de la rangée j : resserrée vers la tête, où la toile s'arrondit. */
export const rowHeight = (t: number): number => 1 - (1 - t) ** 1.7;

/** Surface de toile (m²), par intégration de la grille. */
export function spinnakerArea(c: Readonly<SpinnakerCorners>, s: Readonly<SpinnakerState>, n = 40): number {
  let area = 0;
  const cell = (i: number, j: number): BoatVec3 => spinnakerPoint(c, s, 0, i / n, rowHeight(j / n));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const p = cell(i, j);
      area += triangle(p, cell(i + 1, j), cell(i + 1, j + 1)) + triangle(p, cell(i + 1, j + 1), cell(i, j + 1));
    }
  }
  return area;
}

function triangle(a: BoatVec3, b: BoatVec3, c: BoatVec3): number {
  const [ux, uy, uz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const [vx, vy, vz] = [c.x - a.x, c.y - a.y, c.z - a.z];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
}
