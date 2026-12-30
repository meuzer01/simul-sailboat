/**
 * AMARRAGE (règles de fab dans contracts/mooring.ts) : le voilier presque arrêté
 * dans une place s'y amarre tout seul ; le moteur en marche avant ou arrière le libère.
 */
import type { Berth, BoatControls, BoatState, MooringState } from '@/contracts';
import { MOOR_MAX_SPEED_KNOTS } from '@/contracts';
import { bearingToUnit } from '@/core/frame';
import type { Meters, Seconds } from '@/core/units';
import { degToRad, knotsToMs, lerpAngle, wrapAngle2Pi, wrapAnglePi } from '@/core/units';
import { inGear } from '@/physics/engine';

/** Écart toléré avec la pose idéale : le long du bateau, puis en travers. */
const REACH: Record<Berth['kind'], [Meters, Meters]> = { catway: [2.2, 1.8], quai: [4, 1.8] };
const MAX_ANGLE = degToRad(30);
/** Temps que met l'équipage à ramener le bateau à sa place ; le moteur reste au point mort. */
export const MOORING_TIME: Seconds = 2.5;
/** Après un départ, il faut s'être éloigné de la place pour s'y amarrer de nouveau (sauf au point mort). */
const LEFT_DISTANCE: Meters = 3;

/** Place où le bateau se trouve, s'il est assez bien aligné ; on peut y entrer par l'avant ou par l'arrière. */
export function berthAt(boat: Readonly<BoatState>, berths: readonly Berth[]): Berth | null {
  for (const b of berths) {
    const u = bearingToUnit(b.heading);
    const dx = boat.position.x - b.position.x;
    const dy = boat.position.y - b.position.y;
    const [along, across] = REACH[b.kind];
    if (Math.abs(dx * u.x + dy * u.y) > along || Math.abs(dx * u.y - dy * u.x) > across) continue;
    const gap = Math.abs(wrapAnglePi(boat.heading - b.heading));
    if (Math.min(gap, Math.PI - gap) <= MAX_ANGLE) return b;
  }
  return null;
}

export class Mooring {
  state: MooringState | null = null;
  private leaving: Berth | null = null;

  constructor(private readonly berths: readonly Berth[]) {}

  clear(): void {
    this.state = null;
    this.leaving = null;
  }

  /** Après la physique et les chocs : amarre, tient ou libère le voilier. */
  step(boat: BoatState, controls: BoatControls, simTime: Seconds): void {
    if (this.state) return this.hold(boat, controls, simTime);
    const l = this.leaving;
    if (l && (!inGear(controls) || Math.hypot(boat.position.x - l.position.x, boat.position.y - l.position.y) > LEFT_DISTANCE)) this.leaving = null;
    if (Math.hypot(boat.velocity.x, boat.velocity.y) >= knotsToMs(MOOR_MAX_SPEED_KNOTS)) return;
    const berth = berthAt(boat, this.berths);
    if (!berth || berth === this.leaving) return;
    const reversed = Math.abs(wrapAnglePi(boat.heading - berth.heading)) > Math.PI / 2;
    this.state = {
      berth,
      simTime,
      from: { position: { ...boat.position }, heading: boat.heading },
      heading: reversed ? wrapAngle2Pi(berth.heading + Math.PI) : berth.heading,
    };
    this.hold(boat, controls, simTime);
  }

  private hold(boat: BoatState, controls: BoatControls, simTime: Seconds): void {
    const m = this.state!;
    const t = simTime - m.simTime;
    if (t < MOORING_TIME) {
      if (controls.engine) controls.engine.throttle = 0;
    } else if (inGear(controls) && boat.engine?.running) {
      this.state = null;
      this.leaving = m.berth;
      return;
    }
    const p = Math.min(1, t / MOORING_TIME);
    const k = p * p * (3 - 2 * p);
    boat.position.x = m.from.position.x + (m.berth.position.x - m.from.position.x) * k;
    boat.position.y = m.from.position.y + (m.berth.position.y - m.from.position.y) * k;
    boat.heading = wrapAngle2Pi(lerpAngle(m.from.heading, m.heading, k));
    boat.velocity = { x: 0, y: 0 };
    boat.yawRate = 0;
  }
}
