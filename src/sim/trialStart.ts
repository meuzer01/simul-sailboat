/**
 * Départ d'essai (développement seulement) : `?depart=picarde` ou `?depart=C31`
 * pose le voilier, voiles rangées et arrêté, à 45 m d'une place d'amarrage, face à elle.
 */
import { MAIN_LOWERED } from '@/contracts';
import { bearingToUnit } from '@/core/frame';
import { wrapAngle2Pi } from '@/core/units';
import { ALL_BERTHS, BERTHS } from '@/world/harbour';
import type { Simulation } from './simulation';

const DISTANCE = 45;

export function trialStart(sim: Simulation, wanted: string): boolean {
  const w = wanted.toLowerCase();
  const berth = ALL_BERTHS.find((b) => b.id.toLowerCase() === w) ?? BERTHS.find((b) => b.place.toLowerCase().includes(w));
  if (!berth) return false;
  const place = (): void => {
    const { boat, prevBoat, controls } = sim.state;
    // Le cap d'une place le long d'un quai pointe vers le large ; celui d'un catway, vers le ponton.
    const heading = wrapAngle2Pi(berth.heading + (berth.kind === 'quai' ? Math.PI : 0));
    const u = bearingToUnit(heading);
    for (const b of [boat, prevBoat]) {
      b.position = { x: berth.position.x - u.x * DISTANCE, y: berth.position.y - u.y * DISTANCE };
      b.velocity = { x: 0, y: 0 };
      b.heading = heading;
    }
    controls.sails.mainReef = MAIN_LOWERED;
    controls.sails.jibFurl = 1;
  };
  place();
  sim.events.on('reset', place);
  return true;
}
