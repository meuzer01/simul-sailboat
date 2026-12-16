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
  /**
   * Facteur de déplacement (SimOptions.speedFactor, défaut 1) : la position
   * avance de `velocity × dt × advanceFactor`. Les vitesses, efforts et la
   * télémétrie restent ceux du vrai bateau.
   */
  advanceFactor?: number;
}

export interface BoatPhysics {
  /** État initial au point de départ. */
  createInitialState(specs: BoatSpecs, world: WorldQuery): BoatState;
  step(state: BoatState, input: PhysicsStepInput): BoatTelemetry;
  /**
   * Vrai si, au dernier pas, le bateau s'est arrêté sur un HAUT-FOND (la quille
   * touche la vase : il y a de l'eau, mais moins que le tirant d'eau), et non
   * contre un ouvrage (digue, ponton) ou un bateau. La simulation en fait un
   * échouage qui termine la partie (demande de fab).
   */
  readonly stranded?: boolean;
}
