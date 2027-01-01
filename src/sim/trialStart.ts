/**
 * Départ d'essai (développement seulement) : `?depart=picarde` ou `?depart=C31`
 * pose le voilier, voiles rangées et arrêté, à 45 m d'une place d'amarrage, face à elle.
 *
 * `?depart=porte-b` (ou porte-a) : régate « portes » déjà partie, voilier en route 300 m avant la
 * porte, sur son axe ; `&vent=270` choisit la direction du vent (Nord par défaut). R recommence l'essai.
 */
import { MAIN_LOWERED } from '@/contracts';
import { bearingToUnit } from '@/core/frame';
import { degToRad, wrapAngle2Pi, wrapAnglePi } from '@/core/units';
import { GATES, type Gate } from '@/regatta/gates';
import { ALL_BERTHS, BERTHS } from '@/world/harbour';
import type { Simulation } from './simulation';

const DISTANCE = 45;
const GATE_DISTANCE = 300;

export function trialStart(sim: Simulation, wanted: string, windDeg = 0): boolean {
  const w = wanted.toLowerCase();
  const gate = GATES.find((g) => g.id === w);
  if (gate) return beforeGate(sim, gate, windDeg);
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

function beforeGate(sim: Simulation, gate: Gate, windDeg: number): boolean {
  const axis = degToRad(gate.headingDeg);
  const u = bearingToUnit(axis);
  const position = { x: gate.centre.x - u.x * GATE_DISTANCE, y: gate.centre.y - u.y * GATE_DISTANCE };
  // Vers la porte, ou au plus près du vent si elle est dans son lit.
  const twa = wrapAnglePi(degToRad(windDeg) - axis);
  const close = degToRad(48);
  const heading = Math.abs(twa) >= close ? axis : degToRad(windDeg) - (twa >= 0 ? close : -close);
  const place = (): void => sim.trialRace('portes', { fromDeg: windDeg, speedKmh: 30 }, { ...position }, wrapAngle2Pi(heading));
  place();
  sim.events.on('reset', place);
  return true;
}
