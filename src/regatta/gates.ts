/**
 * Régate de type « PORTES » (demande de fab, 2026-12-29) : trois portes, celle de
 * départ/arrivée (la ligne de la régate classique, course.ts) et deux autres, à
 * passer dans l'ORDRE QUE L'ON VEUT mais chacune dans un SENS imposé, dessiné sur l'eau.
 *
 * Une porte = deux bouées roses, à passer entre les deux. Même convention que la
 * ligne de départ : on la franchit du côté DROIT au côté GAUCHE de a → b.
 *
 * Tout est pur (pas de DOM ni de Three.js), en repère monde (x Est, y Nord, m).
 */
import { bearingToUnit, type Vec2 } from '@/core/frame';
import { degToRad } from '@/core/units';
import { REGATTA_COURSE, cross, reverseCourse, segmentCrossing, type RegattaCourse } from './course';

/** Types de régate (mêmes identifiants que PARCOURS dans server/challenge.mjs). */
export type CourseId = 'classique' | 'portes' | 'brume' | 'tempete' | 'ponts';
export const COURSE_LABEL: Record<CourseId, string> = { classique: 'Classique (tour des bouées)', portes: 'Portes (3 portes, ordre libre)', brume: 'Brume (tour des bouées à l’envers, sans carte)', tempete: 'Tempête (tour des bouées à l’envers, orage autour de la bouée Nord)', ponts: 'Le tour des ponts (4 amarrages, ordre libre)' };
export const isCourseId = (x: unknown): x is CourseId => typeof x === 'string' && Object.hasOwn(COURSE_LABEL, x);

/** Course « brume » (demande de fab, 2026-12-30) : le tour classique en sens inverse, dans le brouillard, carte du lac masquée. */
export const BRUME_COURSE: RegattaCourse = reverseCourse(REGATTA_COURSE);
/** Course « tempête » (demande de fab, 2026-12-30) : le même tour inversé, avec la carte, et un coup de vent en route (storm.ts). */
/** Ligne et bouées d'un type de régate (« portes » n'utilise que la ligne, « ponts » ni l'une ni les autres : piers.ts). */
export const courseFor = (id: CourseId): RegattaCourse => (id === 'brume' || id === 'tempete' ? BRUME_COURSE : REGATTA_COURSE);

/** Mots qui changent avec le sens du parcours. */
export interface CourseWords {
  /** Franchissement de la ligne. */
  line: string;
  /** Sens du tour des bouées. */
  turn: string;
  /** Bord où l'on laisse les bouées. */
  side: string;
}
export const courseWords = (id: CourseId): CourseWords =>
  courseFor(id).turn === 1
    ? { line: 'd’est en ouest', turn: 'dans le sens des aiguilles d’une montre', side: 'tribord' }
    : { line: 'd’ouest en est', turn: 'dans le sens inverse des aiguilles d’une montre', side: 'bâbord' };

export interface Gate {
  id: string;
  /** Nom court : « A », « B ». */
  name: string;
  a: Vec2;
  b: Vec2;
  centre: Vec2;
  /** Cap de passage imposé (°, 0 = Nord, sens horaire). */
  headingDeg: number;
}

export const GATE_WIDTH = 50;

/** Porte de `width` m centrée en `centre`, à franchir au cap `headingDeg`. */
export function makeGate(id: string, name: string, centre: Vec2, headingDeg: number, width = GATE_WIDTH): Gate {
  const d = bearingToUnit(degToRad(headingDeg));
  // a → b : le sens de passage tourné d'un quart de tour vers la droite, pour que « devant » soit à gauche de a → b.
  const u = { x: d.y, y: -d.x };
  const h = width / 2;
  return {
    id,
    name,
    centre,
    headingDeg,
    a: { x: centre.x - u.x * h, y: centre.y - u.y * h },
    b: { x: centre.x + u.x * h, y: centre.y + u.y * h },
  };
}

/**
 * Emplacements : triangles roses de la carte de fab (2026-12-29), au fond des baies
 * nord-ouest et nord-est. Sens (la carte n'en donne pas) : en s'éloignant du départ,
 * vers le fond de chaque baie. Pour inverser une porte, ajouter 180 à son cap.
 */
export const GATES: readonly Gate[] = [
  makeGate('porte-a', 'A', { x: -1612, y: 3807 }, 315),
  makeGate('porte-b', 'B', { x: 1655, y: 3187 }, 45),
];

/** Bouées roses sur l'eau pendant une régate « portes » : la bouée Sud (ligne) et celles des portes. */
export const portesBuoys = (): Vec2[] => [REGATTA_COURSE.startMark.position, ...gateBuoys()];

/** Les deux bouées de chaque porte. */
export const gateBuoys = (gates: readonly Gate[] = GATES): Vec2[] => gates.flatMap((g) => [g.a, g.b]);

/** Le déplacement p0 → p1 passe-t-il la porte ? +1 dans le bon sens, −1 à l'envers, 0 sinon. */
export function gatePassage(g: Gate, p0: Vec2, p1: Vec2): -1 | 0 | 1 {
  if (segmentCrossing(p0, p1, g.a, g.b) === null) return 0;
  const s = (p: Vec2): number => cross(g.b.x - g.a.x, g.b.y - g.a.y, p.x - g.a.x, p.y - g.a.y);
  const s0 = s(p0);
  const s1 = s(p1);
  // Un point posé juste sur la porte compte du côté d'arrivée : le passage n'est vu qu'une fois.
  return s0 < 0 && s1 >= 0 ? 1 : s0 >= 0 && s1 < 0 ? -1 : 0;
}

const POINTS = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'];
/** « vers le nord », « vers l’est »… */
export function towards(headingDeg: number): string {
  const n = POINTS[Math.round((((headingDeg % 360) + 360) % 360) / 45) % 8]!;
  return `vers ${/^[eo]/.test(n) ? 'l’' : 'le '}${n}`;
}
