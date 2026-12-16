/**
 * Collisions du voilier du joueur avec les autres bateaux (voiliers du trafic
 * et barques de pêche), selon le protocole de fab (voir contracts/collision.ts).
 *
 * Vue de dessus, chaque coque est une « gélule » : un segment le long de l'axe
 * du bateau, épaissi de sa demi-largeur. Il y a contact quand les deux gélules
 * se chevauchent. Au DÉBUT d'un contact, on mesure l'écart entre les caps et la
 * vitesse du joueur, et on décide :
 *   - naufrage : on rend l'événement, la simulation arrête tout (rien d'autre ici) ;
 *   - calage : le voilier est repoussé hors de l'autre coque, perd sa vitesse
 *     vers elle (il garde celle le long d'elle, moins un peu de frottement) et,
 *     tant que son étrave pousse contre l'autre bateau, pivote pour se mettre
 *     dans son axe : il se cale contre lui et repart dans ce sens.
 *
 * Pas de Three.js : tourne au pas fixe de la simulation et se teste sous Node.
 */
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import type { Meters, Radians, Seconds } from '@/core/units';
import { clamp, degToRad, msToKnots, radToDeg, wrapAngle2Pi, wrapAnglePi } from '@/core/units';
import type { BoatSpecs, BoatState, CollisionEvent, HullKind, HullObstacle } from '@/contracts';
import { collisionOutcome } from '@/contracts';

/** Part de la largeur gardée pour la gélule (étrave et tableau sont plus étroits que le maître-bau). */
const BEAM_FILL = 0.9;
/** Perte de vitesse au moment du choc, en cas de calage. */
const BUMP_SPEED_LOSS = 0.2;
/** Frottement continu contre l'autre coque (1/s). */
const RUB_FRICTION = 0.35;
/** Vitesse à laquelle le voilier pivote pour se caler dans l'axe de l'autre bateau (rad/s). */
const ALIGN_RATE = degToRad(45);
/** Marge (m) au-delà de laquelle le contact est rompu (évite de compter deux chocs en glissant). */
const RELEASE_MARGIN = 0.5;

export interface Hull {
  halfLength: Meters;
  radius: Meters;
}

/** Gélule d'un voilier (joueur ou trafic) d'après ses dimensions. */
export function sailboatHull(specs: Pick<BoatSpecs, 'lengthOverall' | 'beam'>): Hull {
  const radius = (specs.beam / 2) * BEAM_FILL;
  return { radius, halfLength: specs.lengthOverall / 2 - radius };
}

/** Gélule d'une barque de pêche (5 m pour 1,9 m de large, à l'échelle de sa longueur). */
export function fishingHull(length: Meters): Hull {
  const radius = ((1.9 * length) / 5 / 2) * BEAM_FILL;
  return { radius, halfLength: length / 2 - radius };
}

export class BoatCollisions {
  /** Bateaux actuellement au contact (clé « kind:index »). */
  private readonly touching = new Set<string>();

  constructor(private readonly player: Hull) {}

  /** Oublie les contacts en cours (nouvelle partie). */
  clear(): void {
    this.touching.clear();
  }

  /**
   * Un pas : détecte les contacts et applique le calage au voilier `boat`.
   * Rend le premier NOUVEAU choc du pas (calage ou naufrage), ou null.
   * Un naufrage arrête le traitement : la simulation s'en charge.
   */
  step(boat: BoatState, obstacles: readonly HullObstacle[], dt: Seconds, simTime: Seconds): CollisionEvent | null {
    let event: CollisionEvent | null = null;
    for (const o of obstacles) {
      const key = `${o.kind}:${o.index}`;
      const c = contact(boat.position, boat.heading, this.player, o);
      const reach = this.player.radius + o.radius;
      if (c.distance >= reach) {
        if (c.distance > reach + RELEASE_MARGIN) this.touching.delete(key);
        continue;
      }
      const fresh = !this.touching.has(key);
      this.touching.add(key);
      if (fresh) {
        const angleDeg = headingGapDeg(boat.heading, o.heading);
        const speedKnots = msToKnots(Math.hypot(boat.velocity.x, boat.velocity.y));
        const ev: CollisionEvent = {
          outcome: collisionOutcome(angleDeg, speedKnots),
          kind: o.kind,
          index: o.index,
          angleDeg,
          speedKnots,
          point: { x: c.onOther.x + c.normal.x * o.radius, y: c.onOther.y + c.normal.y * o.radius },
          simTime,
        };
        if (ev.outcome === 'naufrage') return ev;
        event ??= ev;
        // Le choc : un peu de vitesse perdue.
        boat.velocity.x *= 1 - BUMP_SPEED_LOSS;
        boat.velocity.y *= 1 - BUMP_SPEED_LOSS;
      }
      slide(boat, c.normal, reach - c.distance, dt);
    }
    return event;
  }
}

/** Écart entre deux caps (°, 0..180). */
export function headingGapDeg(a: Radians, b: Radians): number {
  return Math.abs(radToDeg(wrapAnglePi(a - b)));
}

/** Calage : on sort le voilier de l'autre coque et on le fait glisser le long d'elle. */
function slide(boat: BoatState, n: Vec2, depth: Meters, dt: Seconds): void {
  boat.position.x += n.x * depth;
  boat.position.y += n.y * depth;
  const vn = boat.velocity.x * n.x + boat.velocity.y * n.y;
  if (vn < 0) {
    boat.velocity.x -= n.x * vn;
    boat.velocity.y -= n.y * vn;
  }
  const rub = Math.exp(-RUB_FRICTION * dt);
  boat.velocity.x *= rub;
  boat.velocity.y *= rub;

  // Étrave qui pousse contre l'autre coque : le voilier pivote pour longer la coque au point de
  // contact (le long du bord, c'est l'axe de l'autre bateau ; à l'étrave ou au tableau, il en fait le
  // tour), dans le sens le plus proche de son cap. S'il s'écarte (barre), on le laisse partir.
  const bow = bearingToUnit(boat.heading);
  const push = bow.x * n.x + bow.y * n.y;
  if (push >= 0) return;
  // Tangente au point de contact, orientée du côté où pointe l'étrave (à défaut, vers tribord).
  const side = bow.x * n.y - bow.y * n.x >= 0 ? 1 : -1;
  const axis = Math.atan2(side * n.y, -side * n.x);
  const turn = clamp(wrapAnglePi(axis - boat.heading), -ALIGN_RATE * dt, ALIGN_RATE * dt);
  boat.heading = wrapAngle2Pi(boat.heading + turn);
  const cs = Math.cos(turn);
  const sn = Math.sin(turn);
  // Rotation de la vitesse avec le bateau (cap compté dans le sens horaire).
  const vx = boat.velocity.x;
  const vy = boat.velocity.y;
  boat.velocity.x = vx * cs + vy * sn;
  boat.velocity.y = -vx * sn + vy * cs;
  boat.yawRate *= 0.5;
}

interface Contact {
  /** Distance entre les deux segments (m). */
  distance: number;
  /** Normale unitaire de l'autre bateau vers le joueur. */
  normal: Vec2;
  /** Point le plus proche sur le segment de l'autre bateau. */
  onOther: Vec2;
}

/** Plus courte distance entre le segment du joueur et celui de l'autre bateau. */
export function contact(p: Vec2, heading: Radians, hull: Hull, o: HullObstacle): Contact {
  const u = bearingToUnit(heading);
  const w = bearingToUnit(o.heading);
  const quick = Math.hypot(p.x - o.position.x, p.y - o.position.y);
  const far = hull.halfLength + hull.radius + o.halfLength + o.radius + 1;
  if (quick > far) return { distance: quick, normal: { x: 0, y: 1 }, onOther: o.position };
  const a0 = { x: p.x - u.x * hull.halfLength, y: p.y - u.y * hull.halfLength };
  const b0 = { x: o.position.x - w.x * o.halfLength, y: o.position.y - w.y * o.halfLength };
  const [s, t] = closestOnSegments(a0, scaleV(u, 2 * hull.halfLength), b0, scaleV(w, 2 * o.halfLength));
  const cp = { x: a0.x + u.x * 2 * hull.halfLength * s, y: a0.y + u.y * 2 * hull.halfLength * s };
  const co = { x: b0.x + w.x * 2 * o.halfLength * t, y: b0.y + w.y * 2 * o.halfLength * t };
  const dx = cp.x - co.x;
  const dy = cp.y - co.y;
  const d = Math.hypot(dx, dy);
  let normal: Vec2;
  if (d > 1e-6) normal = { x: dx / d, y: dy / d };
  else {
    // Axes qui se croisent : on sort par le côté de l'autre bateau où se trouve le joueur.
    const side = (p.x - o.position.x) * w.y - (p.y - o.position.y) * w.x >= 0 ? 1 : -1;
    normal = { x: side * w.y, y: -side * w.x };
  }
  return { distance: d, normal, onOther: co };
}

const scaleV = (v: Vec2, k: number): Vec2 => ({ x: v.x * k, y: v.y * k });

/**
 * Paramètres (s, t) ∈ [0,1]² des points les plus proches des segments
 * P(s) = a + s·d1 et Q(t) = b + t·d2 (Ericson, Real-Time Collision Detection, 5.1.9).
 */
function closestOnSegments(a: Vec2, d1: Vec2, b: Vec2, d2: Vec2): [number, number] {
  const r = { x: a.x - b.x, y: a.y - b.y };
  const A = d1.x * d1.x + d1.y * d1.y;
  const E = d2.x * d2.x + d2.y * d2.y;
  const F = d2.x * r.x + d2.y * r.y;
  if (A <= 1e-9 && E <= 1e-9) return [0, 0];
  if (A <= 1e-9) return [0, clamp(F / E, 0, 1)];
  const C = d1.x * r.x + d1.y * r.y;
  if (E <= 1e-9) return [clamp(-C / A, 0, 1), 0];
  const B = d1.x * d2.x + d1.y * d2.y;
  const den = A * E - B * B;
  let s = den > 1e-9 ? clamp((B * F - C * E) / den, 0, 1) : 0;
  let t = (B * s + F) / E;
  if (t < 0) {
    t = 0;
    s = clamp(-C / A, 0, 1);
  } else if (t > 1) {
    t = 1;
    s = clamp((B - C) / A, 0, 1);
  }
  return [s, t];
}

/** Gélules des autres bateaux pour un pas (voiliers du trafic encore à flot + barques). */
export function hullObstacles(
  traffic: readonly { id: number; state: BoatState }[],
  trafficHull: Hull,
  fishing: readonly { position: Vec2; heading: Radians; length: Meters }[],
  skip?: { kind: HullKind; index: number } | null,
): HullObstacle[] {
  const out: HullObstacle[] = [];
  for (const b of traffic) {
    if (skip?.kind === 'voilier' && skip.index === b.id) continue;
    out.push({ kind: 'voilier', index: b.id, position: b.state.position, heading: b.state.heading, ...trafficHull });
  }
  fishing.forEach((f, i) => {
    if (skip?.kind === 'peche' && skip.index === i) return;
    out.push({ kind: 'peche', index: i, position: f.position, heading: f.heading, ...fishingHull(f.length) });
  });
  return out;
}
