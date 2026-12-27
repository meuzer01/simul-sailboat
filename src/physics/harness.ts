/**
 * Banc d'essai SANS navigateur : fait naviguer le bateau à un angle de vent
 * réel donné, avec un pilote automatique et un réglage d'écoutes « idéal »
 * (incidence visée). Sert aux tests et au calage sur les polaires.
 */
import type { BoatControls, BoatSpecs, BoatState, BoatTelemetry, WindSample, WorldQuery } from '@/contracts';
import { FIRST_265, defaultControls } from '@/contracts';
import { windFromToVector } from '@/core/frame';
import type { Radians } from '@/core/units';
import { clamp, wrapAnglePi } from '@/core/units';
import { idealSpinnakerControls } from './spinnaker';
import { SpinnakerCrew } from './spinnakerCrew';
import { SailboatPhysics } from './sailboatPhysics';

export const OPEN_WATER: WorldQuery = {
  bounds: { min: { x: -1e6, y: -1e6 }, max: { x: 1e6, y: 1e6 } },
  spawn: { position: { x: 0, y: 0 }, heading: 0, label: 'test' },
  depthAt: () => 10,
  isNavigable: () => true,
};

export const DT = 1 / 120;
/** Envoi du spi après 15 s de route. */
const HOIST_AT_STEP = Math.round(15 / DT);

export function steadyWind(from: Radians, speed: number): WindSample {
  return { from, speed, velocity: windFromToVector(from, speed) };
}

/** Écoute qui place la voile à `alphaTarget` d'incidence pour un angle de vent apparent donné. */
export function sheetFor(specs: BoatSpecs, id: 'main' | 'jib', awa: Radians, alphaTarget: Radians): number {
  const s = specs.sails[id];
  const angle = Math.abs(awa) - alphaTarget;
  return clamp((angle - s.minSheetAngle) / (s.maxSheetAngle - s.minSheetAngle), 0, 1);
}

export interface RunResult {
  state: BoatState;
  telemetry: BoatTelemetry;
  physics: SailboatPhysics;
  /** Vitesse surface moyenne sur la fin de l'essai (m/s). */
  meanSpeed: number;
}

export interface RunOptions {
  specs?: BoatSpecs;
  duration?: number;
  /** Incidence visée par le régleur automatique (rad). `null` = écoutes fixes `controls`. */
  alphaMain?: number | null;
  alphaJib?: number | null;
  controls?: BoatControls;
  /** Sous spi, génois enroulé : `true` = réglage idéal suivi en continu, sinon écarts aux réglages idéaux (commandes 0..1). */
  spinnaker?: boolean | { sheet?: number; guy?: number };
}

/** Navigue à angle de vent réel constant (pilote auto sur le TWA). */
export function sailAtTwa(twa: Radians, tws: number, opts: RunOptions = {}): RunResult {
  const specs = opts.specs ?? FIRST_265;
  const physics = new SailboatPhysics();
  const state = physics.createInitialState(specs, OPEN_WATER);
  const wind = steadyWind(0, tws);
  state.heading = wrapAnglePi(-twa); // TWA = from - heading
  const controls = opts.controls ?? defaultControls();
  const duration = opts.duration ?? 90;
  const steps = Math.round(duration / DT);
  const spi = opts.spinnaker ? { sheet: 0, guy: 0, ...(opts.spinnaker === true ? {} : opts.spinnaker) } : null;
  const crew = new SpinnakerCrew();
  let telemetry = physics.step(state, { dt: DT, simTime: 0, specs, controls, wind, world: OPEN_WATER });
  let acc = 0;
  let n = 0;
  for (let i = 1; i < steps; i++) {
    const err = wrapAnglePi(telemetry.trueWindAngle - twa);
    // Tourner vers tribord fait diminuer le TWA signé, sur les deux amures.
    controls.rudder = clamp(2.5 * err - 1.5 * state.yawRate, -1, 1);
    if (opts.alphaJib !== null) controls.sails.jibSheet = sheetFor(specs, 'jib', telemetry.apparentWindAngle, opts.alphaJib ?? 0.3);
    if (opts.alphaMain !== null) controls.sails.mainSheet = sheetFor(specs, 'main', telemetry.apparentWindAngle, opts.alphaMain ?? 0.38);
    // Lancé au génois, puis on envoie : à l'arrêt sous GV seule, le bateau remonterait au vent.
    if (spi && i === HOIST_AT_STEP) crew.set(controls, true, telemetry.apparentWindAngle);
    crew.step(controls, state, DT);
    if (spi && controls.sails.spinnaker) {
      const ideal = idealSpinnakerControls(telemetry.apparentWindAngle);
      controls.sails.spinnaker.sheet = clamp(ideal.sheet + spi.sheet, 0, 1);
      controls.sails.spinnaker.guy = clamp(ideal.guy + spi.guy, 0, 1);
    }
    telemetry = physics.step(state, { dt: DT, simTime: i * DT, specs, controls, wind, world: OPEN_WATER });
    if (i > steps * 0.6) {
      acc += telemetry.speedThroughWater;
      n++;
    }
  }
  return { state, telemetry, physics, meanSpeed: acc / Math.max(1, n) };
}

/** Meilleure vitesse en essayant plusieurs incidences de réglage (régleur « parfait »). */
export function bestSpeedAtTwa(twa: Radians, tws: number, specs?: BoatSpecs): RunResult {
  let best: RunResult | null = null;
  for (const aj of [0.2, 0.3, 0.4, 0.55]) {
    for (const am of [0.25, 0.35, 0.45, 0.6]) {
      const r = sailAtTwa(twa, tws, { specs, alphaJib: aj, alphaMain: am, duration: 60 });
      if (!best || r.meanSpeed > best.meanSpeed) best = r;
    }
  }
  return best!;
}
