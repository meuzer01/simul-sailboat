/**
 * MOTEUR du voilier (demande de fab) : un vieux diesel, marche avant et marche
 * arrière, qui ne pousse plus au-delà de 3 nœuds.
 *
 * L'hélice pousse d'autant plus que le bateau est loin de l'allure demandée à la
 * manette : à l'arrêt elle donne tout, à l'allure voulue elle ne donne que ce qu'il
 * faut pour vaincre l'eau et le vent. Plus vite que ça (poussé par le vent), elle ne pousse
 * ni ne freine. En marche avant, elle souffle de l'eau sur le safran : le bateau
 * se dirige donc même presque arrêté ; pas en marche arrière.
 * Voiles rangées seulement (demande de fab) : la simulation y veille.
 */
import type { BoatControls, BoatState, EngineControls, EngineState } from '@/contracts';
import type { MetersPerSecond, Newtons, Seconds } from '@/core/units';
import { clamp, knotsToMs } from '@/core/units';

/** Vitesse que le moteur ne fait pas dépasser, dans les deux sens (demande de fab). */
export const ENGINE_MAX_SPEED: MetersPerSecond = knotsToMs(3);
/** Poussée au point fixe, manette à fond. L'hélice est moins efficace en marche arrière. */
const MAX_THRUST: Newtons = 650;
const ASTERN_EFFICIENCY = 0.7;
/** Écart à l'allure demandée en dessous duquel la poussée diminue. */
const THRUST_BAND: MetersPerSecond = 0.35;
/** Durée du démarreur avant que le diesel ne prenne. */
export const CRANK_TIME: Seconds = 1.4;
/** Temps de réponse du régime (s) : un vieux moteur est lent à monter. */
const REV_TAU: Seconds = 0.8;
/** Vitesse de l'eau soufflée sur le safran à pleine poussée avant. */
const WASH_SPEED: MetersPerSecond = 1.4;

export interface EngineForce {
  thrust: Newtons;
  /** Eau envoyée par l'hélice sur le safran. */
  wash: MetersPerSecond;
}

/** Commandes d'un moteur arrêté, au point mort. */
export const engineOff = (): EngineControls => ({ on: false, throttle: 0 });

/** Le moteur tourne et une marche est enclenchée. */
export const inGear = (c: Readonly<BoatControls>): boolean => (c.engine?.on ?? false) && c.engine!.throttle !== 0;

/** Démarreur, montée en régime, arrêt ; renvoie l'effort de l'hélice pour une vitesse avant `u`. */
export function stepEngine(state: BoatState, controls: Readonly<BoatControls>, u: MetersPerSecond, dt: Seconds): EngineForce {
  const c = controls.engine;
  const on = c?.on ?? false;
  if (!on && !state.engine) return { thrust: 0, wash: 0 };
  const e: EngineState = (state.engine ??= { crank: 0, running: false, power: 0 });
  if (on) {
    e.crank = Math.min(1, e.crank + dt / CRANK_TIME);
    e.running = e.crank >= 1;
  } else {
    e.crank = 0;
    e.running = false;
  }
  const wanted = e.running ? clamp(c!.throttle, -1, 1) : 0;
  e.power += (wanted - e.power) * (1 - Math.exp(-dt / REV_TAU));
  if (!on && Math.abs(e.power) < 0.01) {
    delete state.engine;
    return { thrust: 0, wash: 0 };
  }
  if (!e.running) return { thrust: 0, wash: 0 };

  const way = Math.sign(e.power);
  const missing = ENGINE_MAX_SPEED * Math.abs(e.power) - way * u;
  const load = clamp(missing / THRUST_BAND, 0, 1);
  // À petit régime, l'hélice n'a pas toute sa force, même à l'arrêt.
  const strength = 0.25 + 0.75 * Math.abs(e.power);
  const thrust = way * MAX_THRUST * strength * load * (way < 0 ? ASTERN_EFFICIENCY : 1);
  return { thrust, wash: way > 0 ? WASH_SPEED * Math.sqrt(thrust / MAX_THRUST) : 0 };
}
