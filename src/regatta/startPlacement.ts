/**
 * Où poser le voilier au lancement d'une course avec procédure de départ (demande de fab) :
 * à 90 m de la ligne, du côté départ, cap sur la ligne, à 3 nœuds. Si la ligne est face au
 * vent, il part au près, voiles bordées, pour ne pas s'arrêter. Fonctions pures.
 */
import { bearingToUnit, type Vec2 } from '@/core/frame';
import { clamp, degToRad, wrapAngle2Pi, wrapAnglePi, type Radians } from '@/core/units';
import type { BoatSpecs, SailId } from '@/contracts';
import { FIRST_265_PHYSICS } from '@/physics/params';
import { idealAngleOfAttack } from '@/physics/trimGuide';
import type { RegattaCourse } from './course';

export const PLACE_DISTANCE = 90;
export const PLACE_SPEED_KNOTS = 3;
/** Plus près du vent que cela, le bateau est mis au près, à cet angle exactement. */
export const CLOSE_HAULED: Radians = degToRad(48);
/** Écart minimal avec les autres bateaux (m). */
const CLEARANCE = 45;
/** Secteurs essayés autour de l'axe de la ligne quand la place est prise (°). */
const SECTORS = [0, 15, -15, 30, -30, 45, -45];

export interface StartPlacement {
  position: Vec2;
  heading: Radians;
  /** Vrai si la ligne était trop près du vent : cap de près au lieu du cap direct. */
  closeHauled: boolean;
}

export function startPlacement(course: RegattaCourse, windFrom: Radians, others: readonly Vec2[] = [], free: (p: Vec2) => boolean = () => true): StartPlacement {
  const { lineA: a, lineB: b } = course;
  const centre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // Côté départ = à droite de A → B.
  const back = Math.atan2(b.y - a.y, -(b.x - a.x)); // relèvement ligne → bateau
  const spot = (deg: number): Vec2 => {
    const u = bearingToUnit(back + degToRad(deg));
    return { x: centre.x + u.x * PLACE_DISTANCE, y: centre.y + u.y * PLACE_DISTANCE };
  };
  const gap = (p: Vec2): number => Math.min(Infinity, ...others.map((o) => Math.hypot(o.x - p.x, o.y - p.y)));
  const spots = SECTORS.map(spot).filter(free);
  const position = spots.find((p) => gap(p) >= CLEARANCE) ?? spots.sort((p, q) => gap(q) - gap(p))[0] ?? spot(0);

  const direct = Math.atan2(centre.x - position.x, centre.y - position.y);
  const off = wrapAnglePi(direct - windFrom);
  const closeHauled = Math.abs(off) < CLOSE_HAULED;
  const heading = wrapAngle2Pi(closeHauled ? windFrom + (off >= 0 ? 1 : -1) * CLOSE_HAULED : direct);
  return { position, heading, closeHauled };
}

/** Écoutes (0 = bordée, 1 = choquée) qui font porter les voiles à cet angle du vent apparent. */
export function sheetsFor(specs: BoatSpecs, apparentAngle: Radians): Record<SailId, number> {
  const sheet = (id: SailId): number => {
    const s = specs.sails[id];
    const angle = Math.abs(apparentAngle) - idealAngleOfAttack(id, FIRST_265_PHYSICS);
    return clamp((angle - s.minSheetAngle) / (s.maxSheetAngle - s.minSheetAngle), 0, 1);
  };
  return { main: sheet('main'), jib: sheet('jib') };
}
