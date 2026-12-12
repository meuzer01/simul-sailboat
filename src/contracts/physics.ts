/**
 * Contrat de la PHYSIQUE du bateau (lot « Physique »).
 * Le socle appelle `step` à pas fixe ; la physique MODIFIE `state` en place et
 * RENVOIE la télémétrie du pas.
 */
import type { Seconds } from '@/core/units';
import type { BoatControls, BoatSpecs, BoatState, BoatTelemetry } from './boat';
import type { WindSample } from './wind';
import type { WorldQuery } from './world';

export interface PhysicsStepInput {
  dt: Seconds;
  simTime: Seconds;
  specs: BoatSpecs;
  controls: Readonly<BoatControls>;
  /** Vent réel au niveau du bateau. */
  wind: Readonly<WindSample>;
  world: WorldQuery;
}

export interface BoatPhysics {
  /** État initial au point de départ. */
  createInitialState(specs: BoatSpecs, world: WorldQuery): BoatState;
  step(state: BoatState, input: PhysicsStepInput): BoatTelemetry;
}
