/**
 * État global de la simulation : UNE seule source de vérité, lue par tous.
 * Qui écrit quoi :
 *   controls          ← entrées (ControlInput), une fois par image
 *   wind, windSettings← modèle de vent, à chaque pas fixe
 *   boat, telemetry   ← physique, à chaque pas fixe
 *   prevBoat          ← simulation (copie de `boat` avant chaque pas, pour interpoler)
 *   advice            ← pédagogie, à PEDAGOGY_RATE_HZ
 *   options           ← commandes SimCommand
 */
import type { Seconds } from '@/core/units';
import type { Advice, BoatControls, BoatSpecs, BoatState, BoatTelemetry, WindSample, WindSettings } from '@/contracts';

export interface SimOptions {
  /** Affiche et active chariot, hale-bas, cunningham. */
  advancedControls: boolean;
  /** Affiche les penons (activé par défaut : public débutant). */
  showTelltales: boolean;
  /** Affiche les commentaires pédagogiques. */
  showAdvice: boolean;
}

export const DEFAULT_OPTIONS: SimOptions = {
  advancedControls: false,
  showTelltales: true,
  showAdvice: true,
};

export interface SimState {
  readonly seed: number;
  simTime: Seconds;
  paused: boolean;
  timeScale: number;
  specs: BoatSpecs;
  windSettings: WindSettings;
  /** Vent réel au niveau du bateau, au dernier pas. */
  wind: WindSample;
  controls: BoatControls;
  boat: BoatState;
  prevBoat: BoatState;
  telemetry: BoatTelemetry;
  advice: Advice[];
  options: SimOptions;
}
