/**
 * Chocs du voilier contre les pontons, les catways et les bateaux à quai
 * (règles de fab dans contracts/mooring.ts). Ces obstacles ne bougent pas : la
 * coque est repoussée et pivote autour du point touché, comme un solide.
 *
 * La vitesse comparée aux seuils est celle affichée à l'écran. Une coque qui
 * glisse le long d'un ponton sans s'en rapprocher ne fait pas de choc.
 */
import type { BoatState, CollisionEvent, HullObstacle } from '@/contracts';
import { DOCK_WRECK_SPEED_KNOTS, MOOR_MAX_SPEED_KNOTS } from '@/contracts';
import type { Vec2 } from '@/core/frame';
import type { Meters, Seconds } from '@/core/units';
import { knotsToMs, msToKnots, wrapAngle2Pi } from '@/core/units';
import { contact, headingGapDeg, type Hull } from './boatCollisions';

/** Rebond : presque rien, les défenses et le bois absorbent. */
const BOUNCE = 0.15;
/** Vitesse de rapprochement en dessous de laquelle la coque frôle, sans choc. */
const GRAZE = knotsToMs(0.1);
/** Rayon de giration du voilier au carré (m²). */
const GYRATION2 = 2.2 ** 2;
/** Frottement le long du bois (1/s). */
const RUB = 0.5;
const RELEASE_MARGIN = 0.4;
/** Temps minimal entre deux bruits de choc. */
const SHOCK_REST: Seconds = 0.7;
/** Une place a trois côtés : quelques passes suffisent pour sortir de tous. */
const PASSES = 4;

export class DockCollisions {
  private readonly touching = new Set<number>();
  private lastShock: Seconds = -Infinity;

  constructor(private readonly player: Hull, private readonly docks: readonly HullObstacle[]) {}

  clear(): void {
    this.touching.clear();
    this.lastShock = -Infinity;
  }

  /** Un pas : repousse la coque et rend le choc le plus récent, ou null. Un naufrage arrête le traitement. */
  step(boat: BoatState, dt: Seconds, simTime: Seconds): CollisionEvent | null {
    const speed = Math.hypot(boat.velocity.x, boat.velocity.y);
    const speedKnots = msToKnots(speed);
    const near = this.docks.filter((o) => {
      const r = o.halfLength + o.radius + this.player.halfLength + this.player.radius + 1;
      return Math.abs(o.position.x - boat.position.x) < r && Math.abs(o.position.y - boat.position.y) < r;
    });
    if (!near.length) {
      this.touching.clear();
      return null;
    }
    let event: CollisionEvent | null = null;
    let rubbed = false;
    for (let pass = 0; pass < PASSES; pass++) {
      let clear = true;
      for (const o of near) {
        const c = contact(boat.position, boat.heading, this.player, o);
        const depth = this.player.radius + o.radius - c.distance;
        if (depth <= 0) {
          if (depth < -RELEASE_MARGIN) this.touching.delete(o.index);
          continue;
        }
        clear = false;
        rubbed = true;
        const point = { x: c.onOther.x + c.normal.x * o.radius, y: c.onOther.y + c.normal.y * o.radius };
        const closing = -approach(boat, c.normal, point);
        const fresh = !this.touching.has(o.index);
        this.touching.add(o.index);
        if (fresh && closing > GRAZE && speedKnots >= MOOR_MAX_SPEED_KNOTS && simTime - this.lastShock >= SHOCK_REST) {
          const outcome = speedKnots > DOCK_WRECK_SPEED_KNOTS ? 'naufrage' : 'choc';
          this.lastShock = simTime;
          event = { outcome, kind: o.kind, index: o.index, angleDeg: headingGapDeg(boat.heading, o.heading), speedKnots, point, simTime };
          if (outcome === 'naufrage') return event;
        }
        push(boat, c.normal, point, depth);
      }
      if (clear) break;
    }
    if (rubbed) {
      const k = Math.exp(-RUB * dt);
      boat.velocity.x *= k;
      boat.velocity.y *= k;
      boat.yawRate *= k;
    }
    return event;
  }
}

/** Bras de levier de la normale au point touché (> 0 = pousser fait tourner dans le sens trigonométrique). */
const lever = (boat: BoatState, n: Vec2, p: Vec2): Meters => (p.x - boat.position.x) * n.y - (p.y - boat.position.y) * n.x;

/** Vitesse d'éloignement de la coque au point touché. Le cap se compte dans le sens horaire. */
function approach(boat: BoatState, n: Vec2, p: Vec2): number {
  return boat.velocity.x * n.x + boat.velocity.y * n.y - boat.yawRate * lever(boat, n, p);
}

function push(boat: BoatState, n: Vec2, p: Vec2, depth: Meters): void {
  const arm = lever(boat, n, p);
  const give = 1 + arm ** 2 / GYRATION2;
  const v = approach(boat, n, p);
  if (v < 0) {
    const j = (-(1 + BOUNCE) * v) / give;
    boat.velocity.x += n.x * j;
    boat.velocity.y += n.y * j;
    boat.yawRate -= (arm / GYRATION2) * j;
  }
  boat.position.x += (n.x * depth) / give;
  boat.position.y += (n.y * depth) / give;
  boat.heading = wrapAngle2Pi(boat.heading - ((arm / GYRATION2) * depth) / give);
}
