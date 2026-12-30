/**
 * Parcours de la RÉGATE DU LAC (demande de fab, 2026-12-12) : un tour des trois
 * bouées roses « Mesnil » dans le sens des aiguilles d'une montre, chaque bouée
 * laissée à l'EXTÉRIEUR du triangle (donc à tribord), départ et arrivée sur la
 * même ligne de 50 m.
 *
 * Ligne (schéma de fab, 2026-12-12, 2e version) : elle part de la bouée SUD
 * (au large du port) et s'étend sur 50 m vers le sud, jusqu'au bateau comité
 * (une barque de pêche au mouillage). On la franchit d'est en ouest pour partir,
 * on contourne les bouées Ouest, Nord puis Est par l'extérieur, et l'on revient
 * la franchir d'est en ouest : passer entre la bouée Sud et le comité, c'est
 * laisser la bouée Sud à l'extérieur. Un tour complet dans le sens horaire.
 *
 * Tout est pur (pas de DOM ni de Three.js) et en repère monde (x Est, y Nord, m).
 */
import type { Vec2 } from '@/core/frame';
import { REGATTA_MARKS } from '@/world/features';

export interface CourseMark {
  id: string;
  /** Nom court, en français (« Ouest »…). */
  name: string;
  position: Vec2;
  /** Direction unitaire « vers l'extérieur du parcours » depuis la bouée. */
  outward: Vec2;
}

export interface RegattaCourse {
  /**
   * Extrémités de la ligne de départ/arrivée : A côté comité (sud), B côté bouée
   * Sud (nord). Le côté « parcours » est à gauche de A → B (l'ouest) : on part
   * et on arrive en passant du côté droit au côté gauche.
   */
  lineA: Vec2;
  lineB: Vec2;
  /** Bouée Sud, extrémité nord de la ligne (départ et arrivée). */
  startMark: { id: string; name: string; position: Vec2 };
  /** Barque de pêche du comité, au bout sud de la ligne. */
  committee: { position: Vec2; heading: number; length: number };
  /** Bouées à contourner, dans l'ordre (sens horaire depuis la ligne) : Ouest, Nord, Est. */
  marks: readonly CourseMark[];
  /** Sens du tour : 1 = aiguilles d'une montre (classique), −1 = sens inverse (course brume). */
  turn: 1 | -1;
  /** Centre du parcours (moyenne de la ligne et des bouées) : sert à juger le sens horaire. */
  centre: Vec2;
}

/** Longueur de la ligne (m) et distance d'approche qui déclenche le compte à rebours. */
export const LINE_LENGTH = 50;
export const APPROACH_DISTANCE = 50;
/** Compte à rebours avant le départ (s). */
export const COUNTDOWN = 30;
/** Au-delà de cette distance, une bouée ne compte plus (on n'a pas « tourné » autour). */
export const MARK_RAY_LENGTH = 2000;

/** Écart (m) entre le centre de la bouée Sud et le bout de la ligne : la ligne touche la bouée. */
export const LINE_MARK_GAP = 3;

function markById(id: string): Vec2 {
  const m = REGATTA_MARKS.find((b) => b.id === id);
  if (!m) throw new Error(`Bouée de régate inconnue : ${id}`);
  return m.position;
}

/** Construit le parcours à partir des trois bouées du lac (ordre : Ouest, Nord, Est). */
export function buildCourse(): RegattaCourse {
  const sud = markById('regate-sud');
  const lineB = { x: sud.x, y: sud.y - LINE_MARK_GAP };
  const lineA = { x: sud.x, y: lineB.y - LINE_LENGTH };
  const centreLine = { x: sud.x, y: (lineA.y + lineB.y) / 2 };
  const committeeLength = 5;
  const raw = [
    { id: 'regate-ouest', name: 'Ouest', position: markById('regate-ouest') },
    { id: 'regate-nord', name: 'Nord', position: markById('regate-nord') },
    { id: 'regate-est', name: 'Est', position: markById('regate-est') },
  ];
  const pts = [centreLine, ...raw.map((m) => m.position)];
  const centre = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  const marks = raw.map((m) => {
    const dx = m.position.x - centre.x;
    const dy = m.position.y - centre.y;
    const n = Math.hypot(dx, dy);
    return { ...m, outward: { x: dx / n, y: dy / n } };
  });
  return {
    lineA,
    lineB,
    startMark: { id: 'regate-sud', name: 'Sud', position: sud },
    // Barque au mouillage, étrave au vent de régate (Nord), juste au bout de la ligne.
    committee: { position: { x: sud.x, y: lineA.y - committeeLength / 2 - 1.5 }, heading: 0, length: committeeLength },
    marks,
    turn: 1,
    centre,
  };
}

/**
 * Le même parcours à l'envers : bouées dans l'ordre inverse, sens contraire des aiguilles
 * d'une montre, ligne franchie d'ouest en est (extrémités échangées : A côté bouée Sud, B côté comité).
 */
export function reverseCourse(c: RegattaCourse): RegattaCourse {
  return { ...c, lineA: c.lineB, lineB: c.lineA, marks: [...c.marks].reverse(), turn: c.turn === 1 ? -1 : 1 };
}

export const REGATTA_COURSE: RegattaCourse = buildCourse();
/**
 * Plan d'eau de la régate : rectangle autour des bouées et de la ligne, avec
 * une marge. Les autres voiliers y naviguent pour croiser souvent le parcours.
 */
export function courseArea(c: RegattaCourse = REGATTA_COURSE, margin = 250): { min: Vec2; max: Vec2 } {
  const pts = [c.lineA, c.lineB, ...c.marks.map((m) => m.position)];
  return {
    min: { x: Math.min(...pts.map((p) => p.x)) - margin, y: Math.min(...pts.map((p) => p.y)) - margin },
    max: { x: Math.max(...pts.map((p) => p.x)) + margin, y: Math.max(...pts.map((p) => p.y)) + margin },
  };
}

/** Milieu de la ligne de départ/arrivée. */
export const LINE_CENTRE: Vec2 = {
  x: (REGATTA_COURSE.lineA.x + REGATTA_COURSE.lineB.x) / 2,
  y: (REGATTA_COURSE.lineA.y + REGATTA_COURSE.lineB.y) / 2,
};

/** Produit vectoriel 2D (a × b). */
export const cross = (ax: number, ay: number, bx: number, by: number): number => ax * by - ay * bx;

/**
 * Intersection du déplacement p0 → p1 avec le segment a → b.
 * Renvoie la fraction s ∈ [0, 1] du déplacement au point de croisement, ou null.
 */
export function segmentCrossing(p0: Vec2, p1: Vec2, a: Vec2, b: Vec2): number | null {
  const rx = p1.x - p0.x;
  const ry = p1.y - p0.y;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const den = cross(rx, ry, sx, sy);
  if (Math.abs(den) < 1e-12) return null;
  const qx = a.x - p0.x;
  const qy = a.y - p0.y;
  const s = cross(qx, qy, sx, sy) / den; // le long du déplacement
  const u = cross(qx, qy, rx, ry) / den; // le long du segment
  return s >= 0 && s <= 1 && u >= 0 && u <= 1 ? s : null;
}

/** Côté de la ligne : > 0 à gauche de A → B, où l'on entre en franchissant la ligne (l'ouest en classique), < 0 côté départ (l'est). */
export function lineSide(course: RegattaCourse, p: Vec2): number {
  const { lineA: a, lineB: b } = course;
  return cross(b.x - a.x, b.y - a.y, p.x - a.x, p.y - a.y);
}

/** Point de la ligne (segment A-B) le plus proche de p. */
export function closestPointOnLine(course: RegattaCourse, p: Vec2): Vec2 {
  const { lineA: a, lineB: b } = course;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * sx + (p.y - a.y) * sy) / (sx * sx + sy * sy)));
  return { x: a.x + t * sx, y: a.y + t * sy };
}

/** Distance (m) du point p au segment de la ligne. */
export function distanceToLine(course: RegattaCourse, p: Vec2): number {
  const q = closestPointOnLine(course, p);
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/**
 * Passage d'une bouée : le déplacement p0 → p1 coupe-t-il la demi-droite qui part
 * de la bouée vers l'EXTÉRIEUR du parcours ? +1 si c'est dans le sens du parcours
 * (horaire en classique, bouée laissée à tribord : bon passage), −1 dans l'autre sens,
 * 0 sinon. Passer entre la bouée et le centre du parcours (à l'intérieur du
 * triangle) ne coupe jamais cette demi-droite.
 */
export function markPassage(course: RegattaCourse, mark: CourseMark, p0: Vec2, p1: Vec2): -1 | 0 | 1 {
  const end = {
    x: mark.position.x + mark.outward.x * MARK_RAY_LENGTH,
    y: mark.position.y + mark.outward.y * MARK_RAY_LENGTH,
  };
  if (segmentCrossing(p0, p1, mark.position, end) === null) return 0;
  // Sens de rotation autour du centre : horaire (vu de dessus, Nord en haut) = produit vectoriel négatif.
  const c = cross(p0.x - course.centre.x, p0.y - course.centre.y, p1.x - p0.x, p1.y - p0.y);
  if (c === 0) return 0;
  return c < 0 === (course.turn === 1) ? 1 : -1;
}
